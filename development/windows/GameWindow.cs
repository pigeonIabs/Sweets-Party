using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// The Node host owns game state and networking. This window only displays
// that host, in a persistent profile separate from the user's web browser.
internal sealed class GameWindow : Form
{
    const int NeedRuntime = 42, RetryWithWarp = 43, StartupFailure = 44;
    static readonly string Home = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Kirby's Sweets Party");
    readonly WebView2 view = new WebView2();
    readonly Uri game;
    readonly bool software;
    int result;
    Process browser;

    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr context);

    internal static void Log(string message)
    {
        try {
            Directory.CreateDirectory(Home);
            File.AppendAllText(Path.Combine(Home, "graphics.log"),
                DateTime.UtcNow.ToString("o") + " " + message + Environment.NewLine);
        } catch { }
    }

    internal static string RuntimeVersion()
    {
        try {
            string arch = RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant();
            string folder = Path.GetDirectoryName(typeof(GameWindow).Assembly.Location);
            CoreWebView2Environment.SetLoaderDllFolderPath(
                Path.Combine(folder, "runtimes", "win-" + arch, "native"));
            var options = new CoreWebView2EnvironmentOptions();
            options.ReleaseChannels = CoreWebView2ReleaseChannels.Stable;
            string version = CoreWebView2Environment.GetAvailableBrowserVersionString(null, options);
            if (String.IsNullOrEmpty(version)) return null;
            Version parsed;
            // Native gzip streams, WebGL 2, CSS containers and the game JS target.
            return Version.TryParse(version.Split(' ')[0], out parsed) && parsed.Major >= 120 ? version : null;
        } catch (WebView2RuntimeNotFoundException) { return null; }
    }

    [STAThread]
    static int Main(string[] args)
    {
        try {
            string version = RuntimeVersion();
            if (version == null) return NeedRuntime;
            if (args.Length == 1 && args[0] == "--check-runtime") {
                Console.WriteLine(version);
                return 0;
            }
            Uri address;
            if (args.Length < 1 || !Uri.TryCreate(args[0], UriKind.Absolute, out address) ||
                address.Scheme != "http" || address.Host != "127.0.0.1" ||
                address.UserInfo.Length != 0 || address.PathAndQuery != "/?backend=self-hosted")
                return StartupFailure;
            bool warp = Array.IndexOf(args, "--software") >= 0;
            Log("WebView2 " + version + (warp ? " / D3D11 WARP" : " / automatic"));
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
            catch (EntryPointNotFoundException) { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var window = new GameWindow(address, warp)) {
                Application.Run(window);
                // A changed GPU backend needs a new WebView process. Give the
                // old one time to release this same profile, including saves.
                if (window.result == RetryWithWarp && window.browser != null) {
                    try { window.browser.WaitForExit(6000); } catch (InvalidOperationException) { }
                }
                return window.result;
            }
        } catch (Exception error) {
            Log(error.ToString());
            return StartupFailure;
        }
    }

    GameWindow(Uri address, bool warp)
    {
        game = address;
        software = warp;
        Text = "Kirby's Sweets Party";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1100, 680);
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(60, 41, 50);
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        Controls.Add(view);
        Shown += StartGame;
    }

    async void StartGame(object sender, EventArgs args)
    {
        try {
            var options = new CoreWebView2EnvironmentOptions();
            options.ReleaseChannels = CoreWebView2ReleaseChannels.Stable;
            if (software) options.AdditionalBrowserArguments = "--use-angle=d3d11-warp";
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Home, "window"), options);
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            browser = Process.GetProcessById((int)core.BrowserProcessId);
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.NewWindowRequested += (s, e) => {
                e.Handled = true;
                Uri link;
                if (e.IsUserInitiated && Uri.TryCreate(e.Uri, UriKind.Absolute, out link) &&
                    link.Scheme == Uri.UriSchemeHttps) {
                    try { Process.Start(new ProcessStartInfo(link.AbsoluteUri) { UseShellExecute = true }); }
                    catch (Exception error) { Log(error.Message); }
                }
            };
            // Probe a blank document before mounting the game or touching saves.
            var loaded = new System.Threading.Tasks.TaskCompletionSource<bool>();
            EventHandler<CoreWebView2NavigationCompletedEventArgs> ready =
                (s, e) => loaded.TrySetResult(e.IsSuccess);
            core.NavigationCompleted += ready;
            core.NavigateToString("<body style='background:#3c2932;color:white;font:18px system-ui'>Preparing graphics…</body>");
            if (!await loaded.Task) throw new Exception("The graphics check could not start.");
            core.NavigationCompleted -= ready;
            string graphics = await core.ExecuteScriptAsync(@"(() => {
                const canvas = () => document.createElement('canvas');
                const ctx = canvas().getContext('2d');
                if (!ctx) return 'Canvas 2D unavailable';
                const gl = canvas().getContext('webgl2',
                    {alpha:false,depth:false,antialias:false,preserveDrawingBuffer:true});
                if (!gl) return 'WebGL 2 unavailable';
                gl.clearColor(0,1,0,1);
                gl.clear(gl.COLOR_BUFFER_BIT);
                const pixel = new Uint8Array(4);
                gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
                const ok = pixel[1] === 255 && gl.getError() === gl.NO_ERROR;
                gl.getExtension('WEBGL_lose_context')?.loseContext();
                return ok ? 'ready' : 'WebGL draw failed';
            })()");
            Log("Graphics check " + graphics);
            if (graphics != "\"ready\"") {
                if (!software) {
                    result = RetryWithWarp;
                    Close();
                    return;
                }
                Log("Windows software graphics also failed. Continuing with the game's recovery controls.");
            }
            core.NavigationStarting += (s, e) => {
                Uri destination;
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out destination) || destination.UserInfo.Length != 0) {
                    e.Cancel = true;
                    return;
                }
                bool isLocalGame = destination.Scheme == game.Scheme && destination.Authority == game.Authority;
                bool isInviteTunnel = destination.Scheme == Uri.UriSchemeHttps &&
                    destination.IsDefaultPort &&
                    destination.Host.EndsWith(".trycloudflare.com", StringComparison.OrdinalIgnoreCase) &&
                    destination.Host.Length > ".trycloudflare.com".Length;
                e.Cancel = !isLocalGame && !isInviteTunnel;
            };
            core.Navigate(game.AbsoluteUri);
        } catch (Exception error) {
            if (IsDisposed) return;
            Log(error.ToString());
            result = error is WebView2RuntimeNotFoundException ? NeedRuntime : StartupFailure;
            Close();
        }
    }
}
