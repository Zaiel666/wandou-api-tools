using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;

[assembly: AssemblyTitle("豌豆工作站安装程序")]
[assembly: AssemblyProduct("豌豆工作站")]
[assembly: AssemblyVersion("__VERSION__.0")]
[assembly: AssemblyFileVersion("__VERSION__.0")]

public static class LocalInstallerCore {
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    const int WM_NCLBUTTONDOWN = 0xA1;
    const int HT_CAPTION = 0x2;

    public static void EnableLongPaths() {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
    }

    static bool IsReparse(string path) {
        return Directory.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;
    }

    static void PlainParents(string path) {
        for (var d = new DirectoryInfo(path); d != null; d = d.Parent) {
            if (d.Exists && (d.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("请选择不经过目录联接的真实本地路径。");
        }
    }

    static bool IsExistingWorkstation(string dir) {
        return !string.IsNullOrWhiteSpace(dir)
            && Directory.Exists(dir)
            && File.Exists(Path.Combine(dir, "豌豆工作站.exe"))
            && File.Exists(Path.Combine(dir, "resources", "app.asar"));
    }

    static string ReadShortcutTarget(string lnkPath) {
        if (!File.Exists(lnkPath)) return null;
        try {
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            dynamic shell = Activator.CreateInstance(shellType);
            dynamic sc = shell.CreateShortcut(lnkPath);
            string target = sc.TargetPath;
            Marshal.FinalReleaseComObject(sc);
            Marshal.FinalReleaseComObject(shell);
            return target;
        } catch { return null; }
    }

    static void WriteShortcut(string lnkPath, string targetExe, string workDir) {
        var shellType = Type.GetTypeFromProgID("WScript.Shell");
        dynamic shell = Activator.CreateInstance(shellType);
        dynamic sc = shell.CreateShortcut(lnkPath);
        sc.TargetPath = targetExe;
        sc.WorkingDirectory = workDir;
        sc.IconLocation = targetExe + ",0";
        sc.Description = "豌豆工作站";
        sc.Save();
        Marshal.FinalReleaseComObject(sc);
        Marshal.FinalReleaseComObject(shell);
    }

    static void DetectDefaults(out string installDir, out string dataDir, out bool existing) {
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        var candidates = new List<string>();
        foreach (var name in new[] { "豌豆工作站.lnk", "豌豆工作站 3.0.lnk" }) {
            string t = ReadShortcutTarget(Path.Combine(desktop, name));
            if (!string.IsNullOrWhiteSpace(t) && string.Equals(Path.GetFileName(t), "豌豆工作站.exe", StringComparison.OrdinalIgnoreCase))
                candidates.Add(Path.GetDirectoryName(t));
        }
        var volumes = new List<string>();
        try {
            foreach (var drive in DriveInfo.GetDrives()) {
                try { if (drive.DriveType == DriveType.Fixed && drive.IsReady) volumes.Add(drive.Name); }
                catch (IOException) {}
                catch (UnauthorizedAccessException) {}
            }
        } catch (IOException) {}
        ChooseDefaults(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), candidates, volumes,
            out installDir, out dataDir, out existing);
    }

    // Probe only known program paths and the presence of a project route.
    // A mounted disk without an existing workstation must not change the defaults.
    static void ChooseDefaults(string local, string roaming, List<string> shortcuts, List<string> volumes,
            out string installDir, out string dataDir, out bool existing) {
        installDir = Path.Combine(local, "Programs", "豌豆工作站");
        dataDir = Path.Combine(roaming, "豌豆工作站3.0");
        string marker = "";
        try { marker = File.ReadAllText(Path.Combine(roaming, ".wandou-studio-root-v3"), Encoding.UTF8).Trim(); }
        catch (IOException) {}
        catch (UnauthorizedAccessException) {}
        string marked = marker.Length == 1 ? volumes.Find(v =>
            string.Equals(v.Substring(0, 1), marker, StringComparison.OrdinalIgnoreCase)) : null;
        var candidates = new List<string>(shortcuts);
        candidates.Add(installDir);
        if (marked != null) candidates.Add(Path.Combine(marked, "AI", "Apps", "豌豆工作站"));
        foreach (var volume in volumes) candidates.Add(Path.Combine(volume, "AI", "Apps", "豌豆工作站"));
        existing = false;
        foreach (var dir in candidates) {
            if (IsExistingWorkstation(dir)) {
                installDir = dir;
                existing = true;
                try {
                    string cfgPath = Path.Combine(dir, "工作站数据位置.json");
                    if (File.Exists(cfgPath)) {
                        var obj = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(cfgPath, Encoding.UTF8));
                        if (obj != null && obj.ContainsKey("root")) {
                            string r = Convert.ToString(obj["root"]);
                            if (!string.IsNullOrWhiteSpace(r) && r.Length >= 4 && r[1] == ':' && (r[2] == '\\' || r[2] == '/')) {
                                dataDir = r;
                                return;
                            }
                        }
                    }
                } catch {}
                break;
            }
        }
        if (marker == "local") return;
        var selected = installDir;
        var previousVolume = marked ?? (existing ? volumes.Find(v =>
            selected.StartsWith(v, StringComparison.OrdinalIgnoreCase)) : null);
        if (previousVolume != null) {
            string previous = Path.Combine(previousVolume, "AI", "Data", "豌豆工作站3.0");
            if (File.Exists(Path.Combine(previous, "偏好设置", "project-storage.json"))) dataDir = previous;
        }
    }

    static void CloseRunningInstance(string installDir) {
        string targetExe = Path.Combine(installDir, "豌豆工作站.exe");
        try {
            var procs = Process.GetProcessesByName("豌豆工作站");
            var matched = new List<Process>();
            foreach (var p in procs) {
                try {
                    if (string.Equals(p.MainModule.FileName, targetExe, StringComparison.OrdinalIgnoreCase)) {
                        matched.Add(p);
                        p.CloseMainWindow();
                    }
                } catch {}
            }
            if (matched.Count > 0) {
                var sw = Stopwatch.StartNew();
                while (sw.ElapsedMilliseconds < 2500) {
                    bool anyAlive = false;
                    foreach (var p in matched) { if (!p.HasExited) anyAlive = true; }
                    if (!anyAlive) break;
                    Thread.Sleep(150);
                }
                foreach (var p in matched) {
                    try { if (!p.HasExited) p.Kill(); } catch {}
                }
                Thread.Sleep(400);
            }
        } catch {}
    }

    static void MoveDirectoryWithRetry(string from, string to) {
        Exception last = null;
        for (int attempt = 0; attempt < 12; attempt++) {
            try {
                Directory.Move(from, to);
                return;
            } catch (Exception ex) {
                last = ex;
                Thread.Sleep(350);
            }
        }
        throw new IOException("目录正在被杀毒软件或旧版程序占用，请稍后重试或先退出豌豆工作站。（" + (last != null ? last.Message : "") + "）");
    }

    static void SafeDeleteDir(string dir) {
        if (!Directory.Exists(dir)) return;
        for (int i = 0; i < 4; i++) {
            try { Directory.Delete(dir, true); return; }
            catch { Thread.Sleep(250); }
        }
    }

    public static void RunInstall(string installDir, string dataDir, bool createLinks, Action<int, string> onProgress) {
        if (string.IsNullOrWhiteSpace(installDir) || !Path.IsPathRooted(installDir) || installDir.StartsWith(@"\\") || installDir.Length > 150)
            throw new IOException("请选择本机磁盘上的有效安装目录。");
        if (string.IsNullOrWhiteSpace(dataDir) || !Path.IsPathRooted(dataDir) || dataDir.StartsWith(@"\\") || dataDir.Length > 150)
            throw new IOException("请选择本机磁盘上的有效数据目录。");

        string target = Path.GetFullPath(installDir).TrimEnd('\\', '/');
        string output = Path.GetFullPath(dataDir).TrimEnd('\\', '/');
        if (target.Length < 4 || target[1] != ':' || target[2] != '\\' || File.Exists(target))
            throw new IOException("请指定独立的程序文件夹。");
        if (output.Length < 4 || output[1] != ':' || output[2] != '\\' || File.Exists(output))
            throw new IOException("请指定独立的数据文件夹。");
        if (string.Equals(target, output, StringComparison.OrdinalIgnoreCase)
            || target.StartsWith(output + "\\", StringComparison.OrdinalIgnoreCase)
            || output.StartsWith(target + "\\", StringComparison.OrdinalIgnoreCase))
            throw new IOException("程序目录与数据目录不能重合或互相包含。");

        PlainParents(target);
        PlainParents(output);

        bool nonEmpty = Directory.Exists(target) && Directory.GetFileSystemEntries(target).Length > 0;
        bool upgrading = nonEmpty && IsExistingWorkstation(target);
        if (nonEmpty && !upgrading)
            throw new IOException("所选程序目录包含其他文件，请选择空文件夹或原「豌豆工作站」目录。");

        string parent = Path.GetDirectoryName(target);
        Directory.CreateDirectory(parent);
        Directory.CreateDirectory(output);

        onProgress(5, "正在校验安装包完整性...");
        var asm = Assembly.GetExecutingAssembly();
        using (var zipStream = asm.GetManifestResourceStream("wandou.package.zip")) {
            if (zipStream == null) throw new IOException("安装包资源缺失，请重新下载。");
            using (var sha = SHA256.Create()) {
                string actualZipHash = BitConverter.ToString(sha.ComputeHash(zipStream)).Replace("-", "").ToLowerInvariant();
                if (!string.Equals(actualZipHash, InstallBuild.Sha256, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("安装包校验未通过，请重新下载完整安装包。");
            }

            string stage = Path.Combine(parent, ".wandou-stage-" + Guid.NewGuid().ToString("N").Substring(0, 10));
            Directory.CreateDirectory(stage);
            bool swapped = false;
            string backupPath = "";
            string backupRoot = target + "-更新备份";

            try {
                zipStream.Position = 0;
                using (var archive = new ZipArchive(zipStream, ZipArchiveMode.Read, true, Encoding.UTF8)) {
                    int total = Math.Max(1, archive.Entries.Count);
                    int done = 0;
                    foreach (var entry in archive.Entries) {
                        string rel = entry.FullName.Replace('\\', '/');
                        if (string.IsNullOrEmpty(rel) || rel.EndsWith("/")) { done++; continue; }
                        string dest = Path.GetFullPath(Path.Combine(stage, rel));
                        if (!dest.StartsWith(stage + "\\", StringComparison.OrdinalIgnoreCase))
                            throw new IOException("安装包内包含异常路径。");
                        Directory.CreateDirectory(Path.GetDirectoryName(dest));
                        using (var src = entry.Open())
                        using (var fs = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None)) {
                            src.CopyTo(fs);
                        }
                        done++;
                        if (done % 6 == 0 || done == total) {
                            int pct = 8 + (done * 80 / total);
                            onProgress(pct, "正在写入程序文件 (" + done + "/" + total + ")...");
                        }
                    }
                }

                if (!File.Exists(Path.Combine(stage, "豌豆工作站.exe")))
                    throw new IOException("解压后的程序不完整，请重试。");

                string cfgJson = new JavaScriptSerializer().Serialize(new Dictionary<string, string> { { "root", output } });
                File.WriteAllText(Path.Combine(stage, "工作站数据位置.json"), cfgJson, new UTF8Encoding(false));

                if (upgrading) {
                    onProgress(90, "正在关闭旧版豌豆工作站并原位覆盖...");
                    CloseRunningInstance(target);
                    Directory.CreateDirectory(backupRoot);
                    backupPath = Path.Combine(backupRoot, "swap-" + DateTime.Now.ToString("yyyyMMddHHmmss"));
                    MoveDirectoryWithRetry(target, backupPath);
                } else if (Directory.Exists(target)) {
                    Directory.Delete(target, false);
                }

                try {
                    onProgress(94, "正在完成替换...");
                    MoveDirectoryWithRetry(stage, target);
                    swapped = true;
                } catch {
                    if (!string.IsNullOrEmpty(backupPath) && Directory.Exists(backupPath) && !Directory.Exists(target)) {
                        try { MoveDirectoryWithRetry(backupPath, target); } catch {}
                    }
                    throw;
                }

                // Clean up temporary swap backup & any older leftover backup folder
                if (!string.IsNullOrEmpty(backupPath)) SafeDeleteDir(backupPath);
                if (Directory.Exists(backupRoot)) SafeDeleteDir(backupRoot);

                if (createLinks) {
                    onProgress(97, "正在更新快捷方式...");
                    string exePath = Path.Combine(target, "豌豆工作站.exe");
                    var folders = new[] {
                        Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), @"Microsoft\Windows\Start Menu\Programs")
                    };
                    foreach (var folder in folders) {
                        try {
                            Directory.CreateDirectory(folder);
                            WriteShortcut(Path.Combine(folder, "豌豆工作站.lnk"), exePath, target);
                            foreach (var oldLnk in new[] { "豌豆工作站 3.0.lnk", "豌豆工作站 3.0.3.lnk" }) {
                                string p = Path.Combine(folder, oldLnk);
                                if (File.Exists(p)) try { File.Delete(p); } catch {}
                            }
                        } catch {}
                    }
                }
                onProgress(100, "安装完成！");
            } finally {
                if (!swapped && Directory.Exists(stage)) SafeDeleteDir(stage);
            }
        }
    }

    static string FreeSpaceText(string dir) {
        try {
            string root = Path.GetPathRoot(dir);
            var di = new DriveInfo(root);
            return "可用 " + (di.AvailableFreeSpace / 1073741824.0).ToString("0.0") + " GB";
        } catch { return ""; }
    }

    sealed class InstallerForm : Form {
        readonly TextBox txtInstall, txtData;
        readonly Label lblInstallHint, lblDataHint, lblStatus, lblPct;
        readonly CheckBox chkLinks;
        readonly Button btnInstall, btnPickInstall, btnPickData, btnClose;
        readonly Panel barTrack, barFill;
        bool busy = false, finished = false;
        string installedExe = "";

        public InstallerForm() {
            string defInstall, defData; bool existing;
            DetectDefaults(out defInstall, out defData, out existing);

            Text = "豌豆工作站 安装程序";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.None;
            DoubleBuffered = true;
            BackColor = ColorTranslator.FromHtml("#11131E");
            ForeColor = ColorTranslator.FromHtml("#E6E8F0");

            float dpi;
            using (var g = CreateGraphics()) dpi = Math.Max(1f, g.DpiX / 96f);
            Func<int, int> S = px => (int)Math.Round(px * dpi);
            ClientSize = new Size(S(580), S(430));

            Color surface = ColorTranslator.FromHtml("#191B26");
            Color surfaceHigh = ColorTranslator.FromHtml("#222534");
            Color border = ColorTranslator.FromHtml("#2E303C");
            Color pea = ColorTranslator.FromHtml("#C9EB76");
            Color peaText = ColorTranslator.FromHtml("#11131E");
            Color muted = ColorTranslator.FromHtml("#A9AAB9");

            Paint += (s, e) => {
                using (var pen = new Pen(border, 1))
                    e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
            };

            // Draggable top header
            var header = new Panel { Left = 1, Top = 1, Width = Width - 2, Height = S(56), BackColor = surface };
            MouseEventHandler drag = (s, e) => {
                if (e.Button == MouseButtons.Left) { ReleaseCapture(); SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HT_CAPTION, IntPtr.Zero); }
            };
            header.MouseDown += drag;

            var lblTitle = new Label {
                Text = "豌豆工作站 · 安装向导", Left = S(22), Top = S(16), Width = S(200), Height = S(26),
                Font = new Font("Microsoft YaHei UI", S(15), FontStyle.Bold, GraphicsUnit.Pixel), ForeColor = ForeColor
            };
            lblTitle.MouseDown += drag;

            var lblVer = new Label {
                Text = "v__VERSION__", Left = S(226), Top = S(18), Width = S(70), Height = S(22),
                BackColor = ColorTranslator.FromHtml("#222B1E"),
                Font = new Font("Consolas", S(12), FontStyle.Bold, GraphicsUnit.Pixel), ForeColor = pea, TextAlign = ContentAlignment.MiddleCenter
            };
            lblVer.MouseDown += drag;

            btnClose = new Button {
                Text = "×", Left = Width - S(46), Top = S(10), Width = S(34), Height = S(34), FlatStyle = FlatStyle.Flat,
                BackColor = surface, ForeColor = muted, Font = new Font("Microsoft YaHei UI", S(18), FontStyle.Regular, GraphicsUnit.Pixel), Cursor = Cursors.Hand
            };
            btnClose.FlatAppearance.BorderSize = 0;
            btnClose.Click += (s, e) => { if (!busy) Close(); };
            header.Controls.AddRange(new Control[] { lblTitle, lblVer, btnClose });
            Controls.Add(header);

            int y = S(76);
            var lblSub = new Label {
                Text = "直接覆盖升级或全新安装，完整保留原有项目、设置与会员登录态。",
                Left = S(24), Top = y, Width = Width - S(48), Height = S(22),
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Regular, GraphicsUnit.Pixel), ForeColor = muted
            };
            Controls.Add(lblSub);

            // Install Dir card
            y += S(34);
            var card1 = new Panel { Left = S(24), Top = y, Width = Width - S(48), Height = S(82), BackColor = surface };
            card1.Controls.Add(new Label {
                Text = "软件安装位置", Left = S(14), Top = S(10), Width = S(140), Height = S(20),
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Bold, GraphicsUnit.Pixel), ForeColor = ForeColor
            });
            lblInstallHint = new Label {
                Text = existing ? "检测到已有工作站（将自动原位覆盖，不留旧副本）" : "独立程序目录",
                Left = S(160), Top = S(10), Width = card1.Width - S(174), Height = S(20), TextAlign = ContentAlignment.MiddleRight,
                Font = new Font("Microsoft YaHei UI", S(11), FontStyle.Regular, GraphicsUnit.Pixel), ForeColor = pea
            };
            txtInstall = new TextBox {
                Text = defInstall, Left = S(14), Top = S(38), Width = card1.Width - S(104), Height = S(30),
                BackColor = surfaceHigh, ForeColor = ForeColor, BorderStyle = BorderStyle.FixedSingle, ReadOnly = true,
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Regular, GraphicsUnit.Pixel)
            };
            btnPickInstall = new Button {
                Text = "更改", Left = card1.Width - S(82), Top = S(37), Width = S(68), Height = S(30),
                FlatStyle = FlatStyle.Flat, BackColor = surfaceHigh, ForeColor = ForeColor, Cursor = Cursors.Hand,
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Regular, GraphicsUnit.Pixel)
            };
            btnPickInstall.FlatAppearance.BorderColor = border;
            btnPickInstall.Click += (s, e) => PickFolder(txtInstall, true);
            card1.Controls.AddRange(new Control[] { lblInstallHint, txtInstall, btnPickInstall });
            Controls.Add(card1);

            // Data Dir card
            y += S(94);
            var card2 = new Panel { Left = S(24), Top = y, Width = Width - S(48), Height = S(82), BackColor = surface };
            card2.Controls.Add(new Label {
                Text = "项目与原图存储位置", Left = S(14), Top = S(10), Width = S(180), Height = S(20),
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Bold, GraphicsUnit.Pixel), ForeColor = ForeColor
            });
            lblDataHint = new Label {
                Text = FreeSpaceText(defData), Left = S(200), Top = S(10), Width = card2.Width - S(214), Height = S(20), TextAlign = ContentAlignment.MiddleRight,
                Font = new Font("Microsoft YaHei UI", S(11), FontStyle.Regular, GraphicsUnit.Pixel), ForeColor = muted
            };
            txtData = new TextBox {
                Text = defData, Left = S(14), Top = S(38), Width = card2.Width - S(104), Height = S(30),
                BackColor = surfaceHigh, ForeColor = ForeColor, BorderStyle = BorderStyle.FixedSingle, ReadOnly = true,
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Regular, GraphicsUnit.Pixel)
            };
            btnPickData = new Button {
                Text = "更改", Left = card2.Width - S(82), Top = S(37), Width = S(68), Height = S(30),
                FlatStyle = FlatStyle.Flat, BackColor = surfaceHigh, ForeColor = ForeColor, Cursor = Cursors.Hand,
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Regular, GraphicsUnit.Pixel)
            };
            btnPickData.FlatAppearance.BorderColor = border;
            btnPickData.Click += (s, e) => PickFolder(txtData, false);
            card2.Controls.AddRange(new Control[] { lblDataHint, txtData, btnPickData });
            Controls.Add(card2);

            // Shortcut checkbox
            y += S(96);
            chkLinks = new CheckBox {
                Text = "创建/更新唯一桌面与开始菜单快捷方式（豌豆工作站）", Checked = true,
                Left = S(26), Top = y, Width = Width - S(52), Height = S(24), ForeColor = muted,
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Regular, GraphicsUnit.Pixel)
            };
            Controls.Add(chkLinks);

            // Progress bar & status
            y += S(34);
            lblStatus = new Label {
                Text = existing ? "准备就绪，点击下方按钮立即原位覆盖升级" : "准备就绪，点击下方按钮立即安装",
                Left = S(24), Top = y, Width = Width - S(110), Height = S(20), ForeColor = muted,
                Font = new Font("Microsoft YaHei UI", S(12), FontStyle.Regular, GraphicsUnit.Pixel)
            };
            lblPct = new Label {
                Text = "", Left = Width - S(86), Top = y, Width = S(62), Height = S(20), TextAlign = ContentAlignment.MiddleRight,
                ForeColor = pea, Font = new Font("Consolas", S(12), FontStyle.Bold, GraphicsUnit.Pixel)
            };
            barTrack = new Panel { Left = S(24), Top = y + S(24), Width = Width - S(48), Height = S(8), BackColor = surfaceHigh };
            barFill = new Panel { Left = 0, Top = 0, Width = 0, Height = S(8), BackColor = pea };
            barTrack.Controls.Add(barFill);
            Controls.AddRange(new Control[] { lblStatus, lblPct, barTrack });

            // Primary action button
            btnInstall = new Button {
                Text = existing ? "覆盖升级豌豆工作站" : "立即安装豌豆工作站",
                Left = S(24), Top = Height - S(62), Width = Width - S(48), Height = S(42),
                FlatStyle = FlatStyle.Flat, BackColor = pea, ForeColor = peaText, Cursor = Cursors.Hand,
                Font = new Font("Microsoft YaHei UI", S(14), FontStyle.Bold, GraphicsUnit.Pixel)
            };
            btnInstall.FlatAppearance.BorderSize = 0;
            btnInstall.Click += OnInstallClick;
            Controls.Add(btnInstall);
        }

        void PickFolder(TextBox box, bool isInstall) {
            if (busy || finished) return;
            using (var dlg = new FolderBrowserDialog { SelectedPath = box.Text }) {
                if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath)) {
                    box.Text = dlg.SelectedPath;
                    if (isInstall) {
                        bool ex = IsExistingWorkstation(box.Text);
                        lblInstallHint.Text = ex ? "检测到已有工作站（将自动原位覆盖，不留旧副本）" : "独立程序目录";
                        btnInstall.Text = ex ? "覆盖升级豌豆工作站" : "立即安装豌豆工作站";
                    } else {
                        lblDataHint.Text = FreeSpaceText(box.Text);
                    }
                }
            }
        }

        async void OnInstallClick(object sender, EventArgs e) {
            if (busy) return;
            if (finished) {
                try {
                    if (File.Exists(installedExe))
                        Process.Start(new ProcessStartInfo(installedExe) { WorkingDirectory = Path.GetDirectoryName(installedExe), UseShellExecute = true });
                } catch {}
                Close();
                return;
            }
            busy = true;
            btnInstall.Enabled = btnPickInstall.Enabled = btnPickData.Enabled = chkLinks.Enabled = btnClose.Enabled = false;
            btnInstall.Text = "正在安装，请稍候...";
            string installDir = txtInstall.Text.Trim();
            string dataDir = txtData.Text.Trim();
            bool links = chkLinks.Checked;

            try {
                await Task.Run(() => RunInstall(installDir, dataDir, links, (pct, msg) => {
                    BeginInvoke(new Action(() => {
                        lblStatus.Text = msg;
                        lblPct.Text = pct + "%";
                        barFill.Width = (int)Math.Round(barTrack.Width * Math.Max(0, Math.Min(100, pct)) / 100.0);
                    }));
                }));
                finished = true;
                installedExe = Path.Combine(installDir, "豌豆工作站.exe");
                lblStatus.ForeColor = ColorTranslator.FromHtml("#C9EB76");
                lblStatus.Text = "安装成功！原项目、设置与登录态均已完整保留。";
                btnInstall.Text = "立即启动豌豆工作站";
                btnInstall.Enabled = btnClose.Enabled = true;
            } catch (Exception ex) {
                lblStatus.ForeColor = ColorTranslator.FromHtml("#F87171");
                lblStatus.Text = ex.Message;
                btnInstall.Text = "重试安装";
                btnInstall.Enabled = btnPickInstall.Enabled = btnPickData.Enabled = chkLinks.Enabled = btnClose.Enabled = true;
            } finally {
                busy = false;
            }
        }
    }

    [STAThread]
    public static int Main(string[] args) {
        EnableLongPaths();
        try { SetProcessDPIAware(); } catch {}
        // Headless automated test mode: --test-install <installDir> <dataDir>
        if (args != null && args.Length >= 3 && args[0] == "--test-install") {
            try {
                RunInstall(args[1], args[2], false, (pct, msg) => Console.WriteLine(pct + "% " + msg));
                return 0;
            } catch (Exception ex) {
                Console.Error.WriteLine(ex.Message);
                return 1;
            }
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new InstallerForm());
        return 0;
    }
}

internal static class InstallBuild { public const string Sha256 = "__ZIP_HASH__"; }
