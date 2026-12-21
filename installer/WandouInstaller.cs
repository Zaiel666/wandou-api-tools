using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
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
[assembly: AssemblyVersion("3.0.0.0")]
[assembly: AssemblyFileVersion("3.0.0.0")]
public static class LocalInstallerCore {
    public static void EnableLongPaths(){
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
    }
    static void PlainParents(string path){
        for(var d=new DirectoryInfo(path);d!=null;d=d.Parent){
            if (d.Exists && (d.Attributes & FileAttributes.ReparsePoint)!=0)
                throw new IOException("请选择不经过目录联接的真实路径。");
        }
    }
    public static string Install(Stream input,string folder,Action<int> progress,Action<string> links){
        if(String.IsNullOrWhiteSpace(folder)||!Path.IsPathRooted(folder)||folder.StartsWith(@"\\")||folder.Length>150)
            throw new IOException("请选择本机磁盘上的独立安装目录。");
        var target=Path.GetFullPath(folder).TrimEnd('\\','/');
        if (target.Length<4||target[1]!=':'||target[2]!='\\'||File.Exists(target))throw new IOException("请指定独立文件夹。");
        PlainParents(target);
        if(Directory.Exists(target)&&Directory.GetFileSystemEntries(target).Length>0)
            throw new IOException("该文件夹已有内容。请选择空文件夹，原版和项目都会保留。");
        var parent=Path.GetDirectoryName(target);
        Directory.CreateDirectory(parent);
        var staging=Path.Combine(parent,".wd3-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        var manifest=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        var files=new List<string>();
        var dirs=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try{
            using(var reader=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("hashes.txt"),Encoding.UTF8)){
                string line;while((line=reader.ReadLine())!=null)manifest.Add(line.Substring(66),line.Substring(0,64));
            }
            using(var hash=SHA256.Create())if(BitConverter.ToString(hash.ComputeHash(input)).Replace("-","").ToLowerInvariant()!=InstallBuild.Sha256)throw new IOException("请重新获取完整安装包。");
            input.Position=0;
            using(var archive=new ZipArchive(input,ZipArchiveMode.Read,true,Encoding.UTF8)){
                if(archive.Entries.Count!=manifest.Count||manifest.Count!=500)throw new IOException("文件清单不完整。");
                int i=0;
                foreach(var item in archive.Entries){
                    var name=item.FullName.Replace('\\','/');
                    var full=Path.GetFullPath(Path.Combine(staging,name));
                    if(!manifest.ContainsKey(name)||!full.StartsWith(staging+"\\",StringComparison.OrdinalIgnoreCase))throw new IOException("存在未知文件。");
                    var dir=Path.GetDirectoryName(full);
                    Directory.CreateDirectory(dir);
                    while(dir.Length>staging.Length){dirs.Add(dir);dir=Path.GetDirectoryName(dir);}
                    using(var output=new FileStream(full,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                        files.Add(full);using(var src=item.Open())src.CopyTo(output);
                    }
                    using(var hash=SHA256.Create())using(var s=File.OpenRead(full)){
                        if(BitConverter.ToString(hash.ComputeHash(s)).Replace("-","").ToLowerInvariant()!=manifest[name])throw new IOException("文件校验失败。");
                    }
                    manifest.Remove(name);i++;if(i%5==0)progress(i*99/archive.Entries.Count);
                }
            }
            if(manifest.Count!=0||!File.Exists(Path.Combine(staging,"豌豆工作站.exe")))throw new IOException("安装文件不完整。");
            PlainParents(target);
            if(Directory.Exists(target)){
                if(Directory.GetFileSystemEntries(target).Length!=0)throw new IOException("目标目录正在使用。");
                Directory.Delete(target,false);
            }
            Directory.Move(staging,target);
            try{links(target);}catch{throw new IOException("程序文件已完整安装，快捷方式创建失败。可在安装目录直接打开豌豆工作站.exe。");}
            progress(100);
            return "";
        }finally{
            if(Directory.Exists(staging)){
                foreach(var f in files)try{File.Delete(f);}catch{}
                var ordered=new List<string>(dirs);ordered.Sort((a,b)=>b.Length.CompareTo(a.Length));
                foreach(var d in ordered)try{Directory.Delete(d,false);}catch{}
                try{Directory.Delete(staging,false);}catch{}
            }
        }
    }

    public static void CreateShortcuts(string target, string desktop, string menu)
    {
        var saved = new Dictionary<string,byte[]>(); var outputs = new List<string>();
        object shell = null;
        try
        {
            shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
            foreach (var folder in new[] { desktop, menu })
            {
                Directory.CreateDirectory(folder); var link = Path.Combine(folder,"豌豆工作站 3.0.lnk"); if(File.Exists(link))throw new IOException("已有同名快捷方式，未覆盖。");
                saved[link] = File.Exists(link) ? File.ReadAllBytes(link) : null; outputs.Add(link);
                object shortcut = shell.GetType().InvokeMember("CreateShortcut",BindingFlags.InvokeMethod,null,shell,new object[] {link});
                try
                {
                    shortcut.GetType().InvokeMember("TargetPath",BindingFlags.SetProperty,null,shortcut,new object[]{Path.Combine(target,"豌豆工作站.exe")});
                    shortcut.GetType().InvokeMember("WorkingDirectory",BindingFlags.SetProperty,null,shortcut,new object[]{target});
                    shortcut.GetType().InvokeMember("Description",BindingFlags.SetProperty,null,shortcut,new object[]{"豌豆工作站 桌面版"});
                    shortcut.GetType().InvokeMember("Save",BindingFlags.InvokeMethod,null,shortcut,null);
                    if (!File.Exists(link)) throw new IOException("未能创建快捷方式。");
                }
                finally { if (System.Runtime.InteropServices.Marshal.IsComObject(shortcut)) System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shortcut); }
            }
        }
        catch { foreach(var link in outputs) { if (saved[link] == null) File.Delete(link); else File.WriteAllBytes(link,saved[link]); } throw; }
        finally { if(shell!=null && System.Runtime.InteropServices.Marshal.IsComObject(shell)) System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell); }
    }
}

internal sealed class InstallerWindow : Form
{
    TextBox location = new TextBox(); Label status = new Label(); Button browse = new Button(), install = new Button(); ProgressBar progress = new ProgressBar(); bool running;
    public InstallerWindow()
    {
        Text = "豌豆工作站 安装 · " + InstallBuild.Version; Font = new Font("Microsoft YaHei",10); ClientSize = new Size(640,430); MinimumSize = new Size(580,440); StartPosition = FormStartPosition.CenterScreen; AutoScaleMode = AutoScaleMode.Dpi;
        var layout = new TableLayoutPanel { Dock=DockStyle.Fill,Padding=new Padding(24),RowCount=7,ColumnCount=1 };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,45)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute,72)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute,45)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute,72)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute,25)); layout.RowStyles.Add(new RowStyle(SizeType.Percent,100)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute,45));
        layout.Controls.Add(new Label {Text="将豌豆工作站 安装到你选择的位置",Font=new Font(Font.FontFamily,16,FontStyle.Bold),Dock=DockStyle.Fill},0,0);
        layout.Controls.Add(new Label {Text="下方是程序安装位置，可以更改。首次使用会提示实际数据位置。\n保存画布后，在项目名对应的文件夹中打开“原图快捷方式”查找图片。",Dock=DockStyle.Fill},0,1);
        var row = new TableLayoutPanel {Dock=DockStyle.Fill,ColumnCount=2}; row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100)); row.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,100)); location.Dock=DockStyle.Fill; location.Text=DefaultDirectory(); browse.Text="选择目录…"; browse.Dock=DockStyle.Fill; row.Controls.Add(location,0,0); row.Controls.Add(browse,1,0); layout.Controls.Add(row,0,2);
        layout.Controls.Add(new Label {Text="3.0 与 2.0、内测版独立安装，旧项目保持原样。\n请选用新的空文件夹。首次启动后可在存储设置中查看项目和原图的实际位置。",Dock=DockStyle.Fill},0,3);
        progress.Dock=DockStyle.Fill;layout.Controls.Add(progress,0,4);status.Dock=DockStyle.Fill;status.Text="选择专用文件夹。安装前请正常保存并关闭已打开的软件。";layout.Controls.Add(status,0,5);install.Text="安装";install.Dock=DockStyle.Right;install.Width=120;layout.Controls.Add(install,0,6);Controls.Add(layout);
        browse.Click += delegate { using(var chooser=new FolderBrowserDialog {Description="选择安装父目录；会在其中使用“豌豆工作站”文件夹",ShowNewFolderButton=true}) if(chooser.ShowDialog(this)==DialogResult.OK) location.Text=Path.Combine(chooser.SelectedPath,"豌豆工作站"); };
        install.Click += async delegate { if(install.Tag==null)await RunInstall(); };
        FormClosing += delegate(object sender,FormClosingEventArgs e) { if(running)e.Cancel=true; };
    }
    static string DefaultDirectory() {
        return Directory.Exists(@"D:\") ? @"D:\AI\Apps\豌豆工作站" : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","豌豆工作站");
    }
    async Task RunInstall()
    {
        running=true;install.Enabled=browse.Enabled=location.Enabled=false;var target=location.Text;status.Text="正在检查安装包和目标目录…";
        try
        {
            var backup=await Task.Run(()=>{
                using(var input=Assembly.GetExecutingAssembly().GetManifestResourceStream("wandou.package.zip"))
                {
                    if(input==null)throw new IOException("安装包资源缺失。");
                    using(var hash=SHA256.Create())if(BitConverter.ToString(hash.ComputeHash(input)).Replace("-","").ToLowerInvariant()!=InstallBuild.Sha256)throw new IOException("安装包完整性校验失败，请重新获取完整安装包。");
                    input.Position=0;
                    return LocalInstallerCore.Install(input,target,p=>BeginInvoke(new Action(()=>{progress.Value=p;status.Text="正在安装… "+p+"%";})),p=>LocalInstallerCore.CreateShortcuts(p,Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"豌豆工作站")));
                }
            });
            status.Text="安装完成。桌面和开始菜单均已创建快捷方式。"+(backup.Length>0?"\n旧程序备份："+backup:"");install.Text="打开软件";install.Enabled=true;
            // The completed window becomes a launch action; no automatic paid/network operation.
            install.Click += delegate { try { Process.Start(new ProcessStartInfo(Path.Combine(target,"豌豆工作站.exe")){WorkingDirectory=target,UseShellExecute=true}); Close(); }catch(Exception e){MessageBox.Show(this,e.Message,"无法启动");} };
            install.Tag="done";
        }
        catch(Exception ex){status.Text="安装未完成："+ex.Message;install.Enabled=browse.Enabled=location.Enabled=true;}
        finally {running=false;}
    }
    [STAThread] static void Main() { LocalInstallerCore.EnableLongPaths();Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);Application.Run(new InstallerWindow()); }
}

internal static class InstallBuild { public const string Version="3.0.0",Sha256="5469d68a4b957d6baf093e76c8ca454229b819c4ef23554d8b718967f5c2da2e"; }
