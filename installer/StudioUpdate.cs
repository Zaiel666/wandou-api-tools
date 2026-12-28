using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Diagnostics;
using System.Threading;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using P=System.IO.Path;

// Runs outside the active application. Only the program folder is swapped.
// The project database and preferences never move. No elevation or forced exit.
internal static class StudioUpdate {
    const string normal="豌豆工作站.exe", portable="豌豆AI工具.exe";
    static readonly StringComparer ci=StringComparer.OrdinalIgnoreCase;
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static readonly string ticket=Guid.NewGuid().ToString("N");
    static readonly string stamp=DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+ticket.Substring(0,8);
    static string install, exe, root, library, ready, target, old, expected, stage, backup, archive, receipt;
    static bool moved, swapped, exited, launched, committed;
    static Process parent;
    static int backed;
    static long total;
    static Dictionary<string,string> args=new Dictionary<string,string>();
    static void Need(bool ok,string message){if(!ok)throw new IOException(message);}
    static void Write(string name,string text) {
        using(var file=new FileStream(name,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
            byte[] bytes=Encoding.UTF8.GetBytes(text);file.Write(bytes,0,bytes.Length);file.Flush(true);
        }
    }
    static void Publish(string name,string text){Write(name+".partial",text);File.Move(name+".partial",name);}
    static string Hash(Stream f){using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();}
    static string Hash(string f){using(var s=File.OpenRead(f))return Hash(s);}
    static string Dir(string s){
        Need(!String.IsNullOrWhiteSpace(s) && Regex.IsMatch(s,@"^[A-Za-z]:[\\/]"),"请连接原保存磁盘。");
        var path=P.GetFullPath(s).TrimEnd('\\');
        Need(path.Length>3 && Directory.Exists(path),"程序或保存位置不可用。");
        for(var d=new DirectoryInfo(path);d!=null;d=d.Parent)Ordinary(d.FullName);
        return path;
    }
    static void Ordinary(string name){Need((File.GetAttributes(name)&FileAttributes.ReparsePoint)==0,"检测到链接或重定向，已保留原文件并停止更新。");}
    static bool Inside(string a,string b){return ci.Equals(a,b)||a.StartsWith(b+"\\",StringComparison.OrdinalIgnoreCase);}
    static bool Overlap(string a,string b){return Inside(a,b)||Inside(b,a);}
    static string Read(string file){
        Ordinary(file);Need(new FileInfo(file).Length<1048576,"设置文件过大。");
        return File.ReadAllText(file,Encoding.UTF8);
    }
    static Dictionary<string,object> Config(string file){return json.Deserialize<Dictionary<string,object>>(Read(file));}
    static string CurrentLibrary(){
        var profile=Dir(P.Combine(root,"偏好设置"));
        var config=Config(P.Combine(profile,"project-storage.json"));
        object pending;
        if(config.TryGetValue("pending",out pending)&&pending!=null)
            Need(Convert.ToString(((Dictionary<string,object>)pending)["status"])=="failed","请先完成存储位置迁移。");
        var active=(Dictionary<string,object>)config["active"];
        var folder=Dir((string)active["directory"]);
        var marker=Config(P.Combine(folder,".wandou-project-storage.json"));
        Need((string)marker["format"]=="wandou-project-storage" && (string)marker["id"]==(string)active["id"],"项目库标记不一致，请恢复原保存位置。");
        return folder;
    }
    static string VersionAt(string folder){
        var name=P.Combine(folder,exe);Ordinary(name);
        var info=FileVersionInfo.GetVersionInfo(name);
        var version=Read(P.Combine(folder,"resources","app","VERSION.txt")).Trim().TrimStart('v');
        Need(info.ProductName=="豌豆工作站" && info.ProductVersion==version+".0" &&
             Regex.IsMatch(version,@"^3\.\d+\.\d+$") && File.Exists(P.Combine(folder,"resources","app.asar")),"程序和版本信息不一致。");
        return version;
    }
    static void Make(string folder){
        Need(!Directory.Exists(folder)&&!File.Exists(folder),"备份或安装目录已存在。");
        Directory.CreateDirectory(folder);Dir(folder);
    }
    static void Copy(string from,string to){
        Ordinary(from);
        Directory.CreateDirectory(P.GetDirectoryName(to));
        using(var input=File.OpenRead(from)){
            using(var output=new FileStream(to,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                input.CopyTo(output);output.Flush(true);
            }
            input.Position=0;
            Need(Hash(input)==Hash(to),"备份校验失败，未替换旧程序。");
            File.SetLastWriteTimeUtc(to,File.GetLastWriteTimeUtc(from));
            backed++;total+=input.Length;
            UpdateWindow.Backup(total,backupSize);
        }
    }
    static readonly HashSet<string> SkipDirs=new HashSet<string>(StringComparer.OrdinalIgnoreCase){
        "Cache","Code Cache","GPUCache","DawnCache","DawnGraphiteCache","DawnWebGPUCache","GrShaderCache","ShaderCache",
        "Crashpad","Service Worker","blob_storage","export-artifacts","media","blobs","temp","tmp",
        "canvas-media","canvas-backups","hot-ui","updates","downloads","originals","previews","thumbnails",
        "IndexedDB","WebStorage","Session Storage","Shared Dictionary","Network","Partitions"
    };
    const long MaxBackupFileBytes = 50L * 1024 * 1024;
    static bool ShouldSkipDir(string name,bool program){
        return !program && SkipDirs.Contains(name);
    }
    static bool ShouldSkipFile(string file,bool program){
        if(program)return false;
        try{return new FileInfo(file).Length > MaxBackupFileBytes;}catch{return false;}
    }
    static void PruneOldBackups(string backupParent,string keepPath){
        try{
            if(string.IsNullOrEmpty(backupParent)||!Directory.Exists(backupParent))return;
            var keepFull=P.GetFullPath(keepPath).TrimEnd('\\');
            foreach(var dir in Directory.EnumerateDirectories(backupParent)){
                var full=P.GetFullPath(dir).TrimEnd('\\');
                if(ci.Equals(full,keepFull))continue;
                try{Directory.Delete(full,true);}catch{}
            }
        }catch{}
    }
    static void Snapshot(string from,string to,bool program){
        if(!from.StartsWith(@"\\?\"))from=@"\\?\"+from;
        if(!to.StartsWith(@"\\?\"))to=@"\\?\"+to;
        Ordinary(from);Directory.CreateDirectory(to);
        foreach(var file in Directory.EnumerateFiles(from)){
            Ordinary(file);
            if(ShouldSkipFile(file,program))continue;
            var dest=P.Combine(to,P.GetFileName(file));
            if(program && File.Exists(dest))continue;
            Copy(file,dest);
        }
        foreach(var child in Directory.EnumerateDirectories(from)){
            var childName=P.GetFileName(child);
            if(ShouldSkipDir(childName,program))continue;
            Snapshot(child,P.Combine(to,childName),program);
        }
    }
    static long backupSize;
    static long Measure(string path){
        if(!path.StartsWith(@"\\?\"))path=@"\\?\"+path;
        Ordinary(path);
        long bytes=0;
        foreach(var f in Directory.EnumerateFiles(path)){
            Ordinary(f);
            long len=new FileInfo(f).Length;
            if(len<=MaxBackupFileBytes)bytes+=len;
        }
        foreach(var d in Directory.EnumerateDirectories(path)){
            if(ShouldSkipDir(P.GetFileName(d),false))continue;
            bytes+=Measure(d);
        }
        return bytes;
    }
    static void Extract(Stream stream){
        Need(stream.Length>0&&stream.Length<=1073741824L && Hash(stream)==expected,"更新包校验失败。");
        stream.Position=0;
        Make(stage);
        using(var zip=new ZipArchive(stream,ZipArchiveMode.Read,true,Encoding.UTF8)){
            Need(zip.Entries.Count>0&&zip.Entries.Count<20000,"更新包文件数异常。");
            long size=0;
            foreach(var entry in zip.Entries){
                string name=entry.FullName.Replace('/','\\');
                foreach(string part in name.Split('\\')){
                    Need(part.Length>0&&part.TrimEnd(' ','.')==part&&part.IndexOfAny(P.GetInvalidFileNameChars())<0&&
                        !Regex.IsMatch(part,@"^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)(?:\.|$)",RegexOptions.IgnoreCase),"更新包路径异常。");
                }
                Need(!ci.Equals(name,"工作站数据位置.json")&&!ci.Equals(name,portable),"更新包不能改写数据位置或旧启动器。");
                if(ci.Equals(name,normal))name=exe;
                string dest=P.GetFullPath(P.Combine(stage,name));
                Need(Inside(dest,stage)&&entry.Length>=0&&entry.Length<=1073741824L&&(size+=entry.Length)<=2147483648L,"更新包内容异常。");
                Directory.CreateDirectory(P.GetDirectoryName(dest));
                using(var input=entry.Open())
                using(var output=new FileStream(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    input.CopyTo(output);Need(output.Length==entry.Length,"安装文件不完整。");
                }
            }
        }
        Need(VersionAt(stage)==target && File.Exists(P.Combine(stage,"resources","wandou-update.exe")),"新版缺少更新组件或目标版本不匹配。");
    }
    static void Move(string from,string to){
        for(int i=0;;i++){
            try{Directory.Move(from,to);return;}
            catch(IOException){if(i>=40)throw;}
            catch(UnauthorizedAccessException){if(i>=40)throw;}
            Thread.Sleep(200);
        }
    }
    static void CheckClosed(){
        foreach(var x in Process.GetProcessesByName(P.GetFileNameWithoutExtension(exe)))using(x){
            string file=null;
            try {file=x.MainModule.FileName;}catch{if(!x.HasExited)throw;}
            Need(!ci.Equals(file,P.Combine(install,exe)),"请保存并退出原工作站后重试。");
        }
    }
    static Process Start(bool check){
        var start=new ProcessStartInfo(P.Combine(install,exe)){WorkingDirectory=install,UseShellExecute=false};
        if(check)start.EnvironmentVariables["WANDOU_UPDATE_TICKET"]=ticket;
        return Process.Start(start);
    }
    static void Record(string state){
        Publish(P.Combine(receipt,state+".json"),json.Serialize(new {state,old,target,backed,total,programBackup=backup,root,library,install}));
    }
    static bool Acknowledged(string marker){
        // The home renderer signals via a create-exclusive file. It may be
        // visible before its writer closes it, or locked by an indexer.
        try{return File.Exists(marker) && Read(marker)==target;}
        catch(IOException){return false;}
        catch(UnauthorizedAccessException){return false;}
    }
    static void Run(Stream package){
        install=Dir(install);root=Dir(root);library=Dir(library);
        Need((exe==normal || (exe==portable && P.GetFileName(install)=="程序文件")) &&
             !Overlap(install,root)&&!Overlap(install,library) && !Inside(root,library) &&
             ci.Equals(CurrentLibrary(),library),"安装位置或项目路径有冲突。");
        var location=P.Combine(install,"工作站数据位置.json");
        if(File.Exists(location)) Need(ci.Equals(Dir((string)Config(location)["root"]),root),"保存位置与运行中的设置不一致。");
        old=VersionAt(install);
        Need(Regex.IsMatch(target,@"^3\.\d+\.\d+$") && new Version(target)>new Version(old),"无需更新或版本不匹配。");
        stage=install+".staging-"+stamp;
        backup=install+"-更新备份\\"+old+"-"+stamp;
        receipt=root+"-更新备份\\"+old+"-"+stamp;
        Need(!Overlap(receipt,install)&&!Overlap(receipt,library)&&!Overlap(backup,root)&&!Overlap(backup,library)&&!Overlap(backup,receipt),"备份目录冲突。");
        Directory.CreateDirectory(P.GetDirectoryName(backup));Dir(P.GetDirectoryName(backup));
        Directory.CreateDirectory(P.GetDirectoryName(receipt));Dir(P.GetDirectoryName(receipt));
#if BRIDGE
        UpdateWindow.Begin(root,install,"v"+old+" → v"+target);
        UpdateWindow.Stage("正在准备更新","正在校验新版程序");
#endif
        Extract(package);
        long bytes=Measure(root)+(Inside(library,root)?0:Measure(library));
        Need(new DriveInfo(P.GetPathRoot(receipt)).AvailableFreeSpace > bytes + 32L*1024*1024,
            "数据盘备份空间不足，至少需 "+(bytes/1048576+33)+" MB。");
        if(parent!=null){
            Need(!parent.HasExited,"工作站已提前退出。");
            Publish(ready,"ready");
            for(int i=0;!File.Exists(ready+".commit");i++){
                if(File.Exists(ready+".cancel")||i>1600||parent.HasExited)return;
                Thread.Sleep(100);
            }
            Need(Read(ready+".commit")=="commit","未确认项目已保存。");
            committed=true;
            Need(parent.WaitForExit(60000)&&parent.ExitCode==0,"程序未正常退出，请检查工作站。");
            Thread.Sleep(500);
        }
        CheckClosed();exited=true;
        UpdateWindow.Begin(root,install,"v"+old+" → v"+target);
        UpdateWindow.Stage("正在备份项目和设置","正在核对文件");
        backupSize=bytes;
        Need(VersionAt(install)==old && ci.Equals(CurrentLibrary(),library),"更新期间设置发生变化。");
        Make(receipt);
        Snapshot(root,P.Combine(receipt,"工作站数据"),false);
        if(!Inside(library,root)) Snapshot(library,P.Combine(receipt,"外部项目库"),false);
        Snapshot(install,stage,true);
        Record("备份已核对");
        UpdateWindow.Backup(0,0);
        UpdateWindow.Stage("正在更新工作站","项目和设置已备份");
        CheckClosed();
        Move(install,backup);moved=true;
        Move(stage,install);swapped=true;
        var marker=P.Combine(P.GetTempPath(),"wd-ready-"+ticket);
        UpdateWindow.Stage("正在重新打开工作站","项目和设置已备份");
        using(var app=Start(true)){
            launched=true;
            for(int i=0;i<1200;i++){
                if(app.HasExited){launched=false;throw new IOException("新版启动失败。");}
                if(Acknowledged(marker)){
                    Record("更新完成");
                    PruneOldBackups(P.GetDirectoryName(backup),backup);
                    PruneOldBackups(P.GetDirectoryName(receipt),receipt);
                    try{File.Delete(marker);}catch(IOException){}catch(UnauthorizedAccessException){}
                    return;
                }
                Thread.Sleep(100);
            }
            Record("等待检查");
            throw new IOException("仍在启动，请检查新窗口。已保留旧程序及备份。");
        }
    }
    [STAThread]
    static int Main(string[] values){
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
        try{
#if BRIDGE
            // The early 3.0 builds have no installer IPC. Use a self-contained
            // transition with the same transaction and a fixed payload digest.
            var candidates=new[]{
                P.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","豌豆工作站",normal),
                P.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"豌豆工作站",normal),
                P.Combine(@"D:\AI\Apps\豌豆工作站",normal)
            };
            var path=values.Length==1?values[0]:Array.Find(candidates,File.Exists);
            if(String.IsNullOrEmpty(path)||!File.Exists(path)){
                using(var file=new OpenFileDialog{Title="选择原来的豌豆工作站",Filter="豌豆工作站|豌豆工作站.exe;豌豆AI工具.exe"}){
                    if(file.ShowDialog()!=DialogResult.OK)return 0;
                    path=file.FileName;
                }
            }
            install=Dir(P.GetDirectoryName(P.GetFullPath(path)));exe=P.GetFileName(path);
            var location=P.Combine(install,"工作站数据位置.json");
            var roaming=Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            var marker=P.Combine(roaming,".wandou-studio-root-v3");
            if(exe==portable)root=P.Combine(P.GetDirectoryName(install),"豌豆工作站3.0");
            else if(File.Exists(location))root=(string)Config(location)["root"];
            else if(File.Exists(marker)){
                var m=Read(marker).Trim();
                if(m=="local")root=P.Combine(roaming,"豌豆工作站3.0");
                else if(m=="D")root=@"D:\AI\Data\豌豆工作站3.0";
                else if(Directory.Exists(m))root=m;
                else Need(false,"无法识别原保存位置。");
            }else Need(false,"未找到工作站数据位置配置。");
            library=CurrentLibrary();target="__TARGET__";expected="__ZIP_HASH__";
            CheckClosed();
            using(var package=Assembly.GetExecutingAssembly().GetManifestResourceStream("studio.zip"))Run(package);
#else
            for(int i=0;i<values.Length;i+=2)args.Add(values[i],values[i+1]);
            ready=args["--ready"];
            Need(args["--protocol"]=="3"&&ci.Equals(ready,P.Combine(AppDomain.CurrentDomain.BaseDirectory,"updater-ready.txt")),"升级参数错误。");
            install=Dir(args["--install"]);exe=args["--exe"];root=args["--root"];library=args["--library"];
            parent=Process.GetProcessById(int.Parse(args["--parent"]));
            // Retain an open process handle before it exits. A lookup by PID
            // after shutdown cannot reliably read the original exit code.
            Need(parent.Handle!=IntPtr.Zero && ci.Equals(parent.MainModule.FileName,P.Combine(install,exe)),"未找到原工作站。");
            target=args["--target"];expected=args["--sha256"];archive=args["--package"];
            Need(ci.Equals(archive,P.Combine(AppDomain.CurrentDomain.BaseDirectory,"wandou-studio-windows-"+target+".zip")),"更新文件位置错误。");
            Ordinary(archive);
            using(var package=File.OpenRead(archive))Run(package);
            if(launched)try{File.Delete(archive);}catch{}
#endif
            UpdateWindow.Finish(null);
            return 0;
        }catch(Exception e){
            string message=e.Message;
            if(!launched && exited){
                try{
                    if(swapped)Move(install,stage);
                    if(moved)Move(backup,install);
                    if(Directory.Exists(receipt))Record("已停止");
                    Start(false);message+=" 已重新打开旧版本。";
                }catch{message+=" 请检查原程序备份："+backup;}
            }
#if !BRIDGE
            if(!committed){
                try{Publish(P.Combine(AppDomain.CurrentDomain.BaseDirectory,"updater-ready.txt.error.json"),json.Serialize(new {message}));}catch{}
                return 1;
            }
#endif
            UpdateWindow.Finish(message);
            return 1;
        }
    }
}
// D20 stage 4 remains visible while Electron is closed. The UI thread never
// touches the installation tree or owns an open handle to the old executable.
internal sealed class UpdateWindow : System.Windows.Forms.Form {
    static volatile string headline="正在校验更新包", detail="", error="";
    static volatile bool finished;
    static Thread ui;
    static long copied,size;
    static bool dark;
    static string version;
    static System.Drawing.Image logo;
    readonly System.Windows.Forms.Timer refresh;
    readonly System.Windows.Forms.Button done;
    readonly float dpi;
    bool closing;
    int S(int px){return (int)Math.Round(px*dpi);}
    protected override void WndProc(ref Message m){
        base.WndProc(ref m);
        if(m.Msg==0x84 && (int)m.Result==1)m.Result=(IntPtr)2; // Allow dragging frameless window
    }
    static System.Drawing.Color Hex(string value){return System.Drawing.ColorTranslator.FromHtml(value);}
    static System.Drawing.Color C(string light,string night){return Hex(dark?night:light);}
    public static void Begin(string root,string install,string versions) {
        if(ui!=null)return;
        version=versions;
        try{
            var theme=File.ReadAllText(P.Combine(root,"偏好设置","ui-theme.json"));
            dark=Regex.IsMatch(theme,"\"theme\"\\s*:\\s*\"dark\"");
        }catch{}
        try{
            using(var input=File.OpenRead(P.Combine(install,"resources","app","logo.ico")))
            using(var icon=new System.Drawing.Icon(input,64,64))logo=icon.ToBitmap();
        }catch{}
        ui=new Thread(()=>{
            try{Application.EnableVisualStyles();using(var w=new UpdateWindow())Application.Run(w);}
            catch{if(error.Length!=0)MessageBox.Show(error,"豌豆工作站更新");}
        });
        ui.SetApartmentState(ApartmentState.STA);ui.IsBackground=true;ui.Start();
    }
    public static void Stage(string title,string text){
        detail=text;headline=title;
    }
    public static void Backup(long saved,long bytes){
        Interlocked.Exchange(ref size,bytes);Interlocked.Exchange(ref copied,saved);
    }
    public static void Finish(string message){
        if(ui==null && message!=null)Begin("","","");
        if(ui==null)return;
        if(message==null){finished=true;ui.Join(1500);}
        else{error=message;ui.Join();}
    }
    static System.Drawing.Drawing2D.GraphicsPath Box(int x,int y,int width,int height,int radius){
        var shape=new System.Drawing.Drawing2D.GraphicsPath();int d=radius*2;
        shape.AddArc(x,y,d,d,180,90);shape.AddArc(x+width-d,y,d,d,270,90);
        shape.AddArc(x+width-d,y+height-d,d,d,0,90);shape.AddArc(x,y+height-d,d,d,90,90);shape.CloseFigure();return shape;
    }
    UpdateWindow(){
        FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.CenterScreen;
        Text="豌豆工作站 · 自动更新中心";AutoScaleMode=AutoScaleMode.None;
        using(var g=CreateGraphics())dpi=Math.Max(1f,g.DpiX/96f);
        ClientSize=new System.Drawing.Size(S(540),S(310));DoubleBuffered=true;
        using(var s=Box(0,0,S(540),S(310),S(20)))Region=new System.Drawing.Region(s);
        BackColor=C("#F0F2F7","#191B26");
        done=new Button{Text="确定",Left=S(436),Top=S(253),Width=S(80),Height=S(36),FlatStyle=FlatStyle.Flat,
           Font=new System.Drawing.Font("Microsoft YaHei UI",S(13),System.Drawing.FontStyle.Bold,System.Drawing.GraphicsUnit.Pixel),
           ForeColor=C("#122900","#151F00"),BackColor=C("#8CE248","#C9EB76"),Visible=false,Cursor=Cursors.Hand};
        done.FlatAppearance.BorderSize=0;
        using(var s=Box(0,0,S(80),S(36),S(8)))done.Region=new System.Drawing.Region(s);
        done.Click+=(o,e)=>{closing=true;Close();};Controls.Add(done);
        FormClosing+=(o,e)=>{if(!closing&&!finished&&error.Length==0)e.Cancel=true;};
        refresh=new System.Windows.Forms.Timer{Interval=16};
        refresh.Tick+=(o,e)=>{
            if(finished){refresh.Stop();closing=true;Close();return;}
            if(error.Length>0 && !done.Visible){done.Visible=true;AcceptButton=done;done.Focus();}
            Invalidate();
        };
        refresh.Start();
    }
    protected override void Dispose(bool disposing){
        if(disposing){if(refresh!=null)refresh.Dispose();if(logo!=null)logo.Dispose();}
        base.Dispose(disposing);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        g.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
        var ink=C("#191B26","#E6E8F0");var subtle=C("#454839","#A9AAB9");
        var line=C("#D5DAE5","#2E303C");var mark=C("#236E12","#C9EB76");
        var accent=C("#8CE248","#C9EB76");var rail=C("#D5DAE5","#323440");
        Action<int,int,int,int,int,System.Drawing.Color> fill=(x,y,w,h,r,c)=>{
            using(var b=new System.Drawing.SolidBrush(c))using(var s=Box(S(x),S(y),S(w),S(h),S(r)))g.FillPath(b,s);
        };
        Action<string,int,int,int,int,int,System.Drawing.Color> label=(s,x,y,w,h,sz,c)=>{
            using(var font=new System.Drawing.Font("Microsoft YaHei UI",S(sz),sz>=16?System.Drawing.FontStyle.Bold:System.Drawing.FontStyle.Regular,System.Drawing.GraphicsUnit.Pixel))
            TextRenderer.DrawText(g,s,font,new System.Drawing.Rectangle(S(x),S(y),S(w),S(h)),c,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix|TextFormatFlags.WordBreak|TextFormatFlags.EndEllipsis);
        };
        using(var pen=new System.Drawing.Pen(line,Math.Max(1f,dpi))){
            using(var outline=Box(0,0,S(540)-1,S(310)-1,S(20)))g.DrawPath(pen,outline);
            g.DrawLine(pen,S(24),S(62),S(516),S(62));
        }
        using(var pen=new System.Drawing.Pen(mark,1.7f*dpi)){
            using(var s=Box(S(28),S(27),S(13),S(19),S(2)))g.DrawPath(pen,s);
            g.DrawLine(pen,S(34),S(30),S(34),S(39));g.DrawLine(pen,S(31),S(36),S(34),S(39));g.DrawLine(pen,S(34),S(39),S(37),S(36));
        }
        label("自动更新中心",42,21,150,30,18,ink);
        if(!String.IsNullOrEmpty(version)){
            fill(340,25,175,24,12,rail);label(version,341,25,173,24,12,subtle);
        }
        fill(24,83,492,error.Length==0?202:151,16,C("#E8EBF2","#1D1F2A"));
        if(error.Length>0){
            label("更新提示",42,96,456,32,16,C("#BA1A1A","#FFB4AB"));
            label(error,42,130,456,90,13,ink);return;
        }
        if(logo!=null)g.DrawImage(logo,S(246),S(105),S(48),S(48));
        label(headline,40,161,460,30,16,ink);
        long bytes=Interlocked.Read(ref size),saved=Interlocked.Read(ref copied);
        fill(142,207,256,8,4,rail);
        if(bytes>0)fill(142,207,Math.Min(256,Math.Max(8,(int)(256.0*saved/bytes))),8,4,accent);
        else fill(142+(int)(96*(1+Math.Sin(Environment.TickCount/390.0))),207,64,8,4,accent);
        string caption=bytes>0?String.Format("已备份并核对 {0:N1} MB",saved/1048576.0):detail;
        label(caption,36,226,468,35,13,subtle);
    }
}
