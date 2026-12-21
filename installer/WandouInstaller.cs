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
[assembly: AssemblyVersion("3.0.1.0")]
[assembly: AssemblyFileVersion("3.0.1.0")]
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
                if(archive.Entries.Count!=manifest.Count||manifest.Count<1)throw new IOException("文件清单不完整。");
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

    [STAThread]
    public static int Main(){
        EnableLongPaths();
        string work=Path.Combine(Path.GetTempPath(),"wd-installer-"+Guid.NewGuid().ToString("N"));
        string program=Path.Combine(work,"program");
        string list=Path.Combine(work,"hashes.txt");
        try{
            Directory.CreateDirectory(work);
            var asm=Assembly.GetExecutingAssembly();
            using(var input=asm.GetManifestResourceStream("wandou.package.zip"))Install(input,program,p=>{},dir=>{});
            using(var table=asm.GetManifestResourceStream("hashes.txt"))
            using(var file=File.Open(list,FileMode.CreateNew,FileAccess.Write)){table.CopyTo(file);}
            string hash;
            using(var alg=SHA256.Create())hash=BitConverter.ToString(alg.ComputeHash(File.ReadAllBytes(list))).Replace("-","").ToLowerInvariant();
            var info=new ProcessStartInfo(Path.Combine(program,"豌豆工作站.exe"),"--wandou-installer --check-list="+hash);
            info.WorkingDirectory=program;info.UseShellExecute=false;
            info.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
            using(var child=Process.Start(info)){child.WaitForExit();return child.ExitCode;}
        }catch(Exception e){MessageBox.Show(e.Message,"豌豆工作站 · 安装未完成",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
        finally{
            // Delete only files in our verified embedded file list at this random path.
            try{
                PlainParents(program);
                var dirs=new HashSet<string>();
                using(var input=Assembly.GetExecutingAssembly().GetManifestResourceStream("hashes.txt"))
                using(var lines=new StreamReader(input,Encoding.UTF8)){
                    string line;
                    while((line=lines.ReadLine())!=null){
                        string name=Path.GetFullPath(Path.Combine(program,line.Substring(66)));
                        if(!name.StartsWith(program+"\\",StringComparison.OrdinalIgnoreCase))continue;
                        string dir=Path.GetDirectoryName(name);
                        PlainParents(dir);
                        try{File.Delete(name);}catch{}
                        while(dir.Length>program.Length){dirs.Add(dir);dir=Path.GetDirectoryName(dir);}
                    }
                }
                var ordered=new List<string>(dirs);ordered.Sort((x,y)=>y.Length.CompareTo(x.Length));
                foreach(var item in ordered)try{Directory.Delete(item,false);}catch{}
                File.Delete(list);Directory.Delete(program,false);Directory.Delete(work,false);
            } catch{}
        }
    }
}
internal static class InstallBuild { public const string Sha256="__ZIP_HASH__"; }
