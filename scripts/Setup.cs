using System;
using System.IO;
using System.Reflection;
using System.Diagnostics;
using System.Windows.Forms;

static class Setup {
    static void Extract(string file) {
        using (var data = Assembly.GetExecutingAssembly().GetManifestResourceStream("plugin.tgz"))
        using (var output = File.Open(file, FileMode.CreateNew, FileAccess.Write)) data.CopyTo(output);
    }

    [STAThread] static int Main(string[] args) {
        try {
            if (args.Length == 2 && args[0] == "--extract") { Extract(args[1]); return 0; }
            if (args.Length != 0) return 2;
            Application.EnableVisualStyles();
            using (var picker = new OpenFileDialog { Title = "API Hub · 请选择已安装的 DeepSeek Harness.exe", Filter = "DeepSeek Harness|DeepSeek Harness.exe" }) {
                if (picker.ShowDialog() != DialogResult.OK) return 1;
                var exe = picker.FileName;
                var archive = Path.Combine(Path.GetDirectoryName(exe), "resources", "app.asar");
                if (!File.Exists(archive)) throw new IOException("请选择 DSH 桌面版安装目录中的程序。");
                var cli = Path.Combine(archive, "dsh", "node_modules", "@deepseek-ai", "dsh", "lib", "bin.js");
                var version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
                if (MessageBox.Show("将安装 API Hub " + version + " 到当前用户的 desktop 配置。请先退出 DSH。" + Environment.NewLine + exe + Environment.NewLine + "继续安装？", "API Hub", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 1;
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DSH-API-Hub", "packages", Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(dir);
                var file = Path.Combine(dir, "dsh-api-hub-" + version + ".tgz");
                Extract(file);
                var argsLine = String.Format("{0}{1}{0} plugin --profile desktop add {0}{2}{0}", (char)34, cli, file);
                var start = new ProcessStartInfo(exe, argsLine) { UseShellExecute = false, WorkingDirectory = dir };
                start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
                using (var process = Process.Start(start)) {
                    process.WaitForExit();
                    if (process.ExitCode != 0) throw new Exception("DSH 安装命令退出码：" + process.ExitCode + "。请检查版本与网络。插件包：" + file);
                }
                MessageBox.Show("安装命令已完成。重新打开 DSH，在侧栏查看 API Hub。", "API Hub");
                return 0;
            }
        } catch (Exception ex) {
            if (args.Length == 0) MessageBox.Show(ex.Message, "API Hub 安装失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
