using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Speech.AudioFormat;
using System.Speech.Synthesis;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Forms;
using NAudio.Wave;
using Whisper.net;

namespace MaxVelocityDaemon;

internal static class Native
{
    public const int WS_EX_LAYERED = 0x00080000;
    public const int WS_EX_TRANSPARENT = 0x00000020;
    public const int WS_EX_TOPMOST = 0x00000008;
    public const int WS_EX_NOACTIVATE = 0x08000000;
    public const int WS_EX_TOOLWINDOW = 0x00000080;

    public const int VK_LBUTTON = 0x01;
    public const int VK_ESCAPE = 0x1B;
    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint MOUSEEVENTF_WHEEL = 0x0800;

    public const uint INPUT_MOUSE = 0;
    public const uint INPUT_KEYBOARD = 1;
    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const uint KEYEVENTF_UNICODE = 0x0004;
    public const int SW_MAXIMIZE = 3;
    public const int SW_MINIMIZE = 6;
    public const int SW_RESTORE = 9;
    public const uint WM_CLOSE = 0x0010;

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT { public uint type; public InputUnion u; }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT
    {
        public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT
    {
        public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT Point);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint gaFlags);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
}

internal sealed class UiElementInfo
{
    public int Id { get; set; }
    public string Type { get; set; } = "";
    public string Name { get; set; } = "";
    public string Value { get; set; } = "";
    public int X { get; set; }
    public int Y { get; set; }
    public int W { get; set; }
    public int H { get; set; }
    public int Cx { get; set; }
    public int Cy { get; set; }
    public bool Enabled { get; set; }
    public bool Focused { get; set; }

    public string CompactLine()
    {
        var label = Name.Replace("\r", " ").Replace("\n", " ").Trim();
        if (label.Length > 48) label = label[..45] + "...";
        var valPart = string.IsNullOrEmpty(Value) ? "" : $" val=\"{(Value.Length > 28 ? Value[..25] + "..." : Value)}\"";
        var foc = Focused ? "*" : "";
        return $"[{Id}]{foc} {Type} \"{label}\"{valPart} @({Cx},{Cy})";
    }
}

internal sealed class OcrLineItem
{
    [JsonPropertyName("text")] public string Text { get; set; } = "";
    [JsonPropertyName("x")] public int X { get; set; }
    [JsonPropertyName("y")] public int Y { get; set; }
    [JsonPropertyName("w")] public int W { get; set; }
    [JsonPropertyName("h")] public int H { get; set; }
}

internal sealed class OverlayItem
{
    [JsonPropertyName("kind")] public string Kind { get; set; } = "box";
    [JsonPropertyName("x")] public int X { get; set; }
    [JsonPropertyName("y")] public int Y { get; set; }
    [JsonPropertyName("w")] public int W { get; set; } = 80;
    [JsonPropertyName("h")] public int H { get; set; } = 32;
    [JsonPropertyName("text")] public string Text { get; set; } = "";
    [JsonPropertyName("color")] public string Color { get; set; } = "cyan";
    [JsonPropertyName("expires_at_ms")] public long ExpiresAtMs { get; set; }
}

internal sealed class OverlayForm : Form
{
    private readonly object _lock = new();
    private readonly List<OverlayItem> _items = new();
    private readonly System.Windows.Forms.Timer _expiryTimer;

    public OverlayForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        BackColor = Color.Magenta;
        TransparencyKey = Color.Magenta;
        Bounds = SystemInformation.VirtualScreen;
        DoubleBuffered = true;

        _expiryTimer = new System.Windows.Forms.Timer { Interval = 120 };
        _expiryTimer.Tick += (_, _) =>
        {
            long now = Environment.TickCount64;
            bool changed;
            lock (_lock)
            {
                int before = _items.Count;
                _items.RemoveAll(i => i.ExpiresAtMs > 0 && now >= i.ExpiresAtMs);
                changed = _items.Count != before;
            }
            if (changed) Invalidate();
        };
        _expiryTimer.Start();
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= Native.WS_EX_LAYERED | Native.WS_EX_TRANSPARENT | Native.WS_EX_TOPMOST | Native.WS_EX_NOACTIVATE | Native.WS_EX_TOOLWINDOW;
            return cp;
        }
    }

    public void SetItems(IEnumerable<OverlayItem> items, bool append)
    {
        if (InvokeRequired) { BeginInvoke(() => SetItems(items, append)); return; }
        lock (_lock)
        {
            if (!append) _items.Clear();
            _items.AddRange(items);
        }
        Bounds = SystemInformation.VirtualScreen;
        Invalidate();
    }

    public void ClearItems()
    {
        if (InvokeRequired) { BeginInvoke(ClearItems); return; }
        lock (_lock) _items.Clear();
        Invalidate();
    }

    private static Color ParseColor(string name) => (name ?? "").ToLowerInvariant() switch
    {
        "lime" or "green" => Color.FromArgb(0, 240, 140),
        "orange" or "amber" => Color.FromArgb(255, 160, 20),
        "red" => Color.FromArgb(255, 70, 85),
        "yellow" => Color.FromArgb(255, 225, 45),
        "violet" or "purple" => Color.FromArgb(190, 110, 255),
        _ => Color.FromArgb(0, 225, 255)
    };

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        List<OverlayItem> snapshot;
        long now = Environment.TickCount64;
        lock (_lock)
        {
            _items.RemoveAll(i => i.ExpiresAtMs > 0 && now >= i.ExpiresAtMs);
            snapshot = new List<OverlayItem>(_items);
        }
        if (snapshot.Count == 0) return;

        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.None;
        g.TextRenderingHint = TextRenderingHint.SingleBitPerPixelGridFit;

        int vLeft = SystemInformation.VirtualScreen.Left;
        int vTop = SystemInformation.VirtualScreen.Top;
        using var bgBrush = new SolidBrush(Color.FromArgb(18, 24, 38));
        using var font = new Font("Consolas", 10f, FontStyle.Bold);
        using var bannerFont = new Font("Consolas", 11.5f, FontStyle.Bold);

        foreach (var item in snapshot)
        {
            Color c = ParseColor(item.Color);
            using var pen = new Pen(c, 2f);
            using var textBrush = new SolidBrush(c);
            int lx = item.X - vLeft;
            int ly = item.Y - vTop;
            string kind = (item.Kind ?? "box").ToLowerInvariant();

            if (kind == "banner")
            {
                string txt = string.IsNullOrWhiteSpace(item.Text) ? "MAXIMUM VELOCITY" : item.Text;
                var sz = g.MeasureString(txt, bannerFont);
                var prim = Screen.PrimaryScreen?.Bounds ?? new Rectangle(0, 0, 1280, 720);
                int bx = (prim.Left - vLeft) + Math.Max(16, prim.Width / 2 - (int)sz.Width / 2 - 14);
                int by = (prim.Top - vTop) + 14;
                var rect = new Rectangle(bx, by, (int)sz.Width + 28, (int)sz.Height + 14);
                g.FillRectangle(bgBrush, rect);
                g.DrawRectangle(pen, rect);
                g.DrawString(txt, bannerFont, textBrush, bx + 14, by + 7);
            }
            else if (kind == "circle")
            {
                int w = Math.Max(16, item.W), h = Math.Max(16, item.H);
                g.DrawEllipse(pen, lx, ly, w, h);
                DrawLabelPill(g, pen, bgBrush, textBrush, font, item.Text, lx, Math.Max(0, ly - 24));
            }
            else if (kind == "reticle")
            {
                int r = 14;
                g.DrawEllipse(pen, lx - r, ly - r, r * 2, r * 2);
                g.DrawLine(pen, lx - r - 6, ly, lx + r + 6, ly);
                g.DrawLine(pen, lx, ly - r - 6, lx, ly + r + 6);
                DrawLabelPill(g, pen, bgBrush, textBrush, font, item.Text, lx + r + 6, ly - 10);
            }
            else if (kind == "label")
            {
                DrawLabelPill(g, pen, bgBrush, textBrush, font, item.Text, lx, ly);
            }
            else
            {
                int w = Math.Max(12, item.W), h = Math.Max(12, item.H);
                g.DrawRectangle(pen, lx, ly, w, h);
                DrawLabelPill(g, pen, bgBrush, textBrush, font, item.Text, lx, Math.Max(0, ly - 24));
            }
        }
    }

    private static void DrawLabelPill(Graphics g, Pen pen, Brush bg, Brush fg, Font font, string text, int x, int y)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        var sz = g.MeasureString(text, font);
        var pill = new Rectangle(x, y, (int)sz.Width + 10, (int)sz.Height + 4);
        g.FillRectangle(bg, pill);
        g.DrawRectangle(pen, pill);
        g.DrawString(text, font, fg, pill.X + 5, pill.Y + 2);
    }
}

internal sealed class WinRtOcrWorker : IDisposable
{
    private readonly object _sync = new();
    private Process? _proc;
    private StreamWriter? _stdin;
    private StreamReader? _stdout;

    private void EnsureStarted()
    {
        if (_proc != null && !_proc.HasExited) return;

        string script = @"
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await-Op($op, $type) {
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  $t.Wait()
  return $t.Result
}
$ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $ocr) { [Console]::Out.WriteLine('NO_OCR'); [Console]::Out.Flush(); exit 1 }
[Console]::Out.WriteLine('READY')
[Console]::Out.Flush()
while (($line = [Console]::In.ReadLine()) -ne $null) {
  if ($line -eq 'EXIT') { break }
  if (-not (Test-Path -LiteralPath $line)) { [Console]::Out.WriteLine('[]'); [Console]::Out.Flush(); continue }
  try {
    $file = Await-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($line)) ([Windows.Storage.StorageFile])
    $stream = Await-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $dec = Await-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Await-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await-Op ($ocr.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    $stream.Dispose()
    $out = @()
    foreach ($ln in $res.Lines) {
      if ($ln.Words.Count -eq 0) { continue }
      $minX = 999999; $minY = 999999; $maxX = 0; $maxY = 0
      foreach ($w in $ln.Words) {
        $r = $w.BoundingRect
        if ($r.X -lt $minX) { $minX = $r.X }
        if ($r.Y -lt $minY) { $minY = $r.Y }
        if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }
        if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }
      }
      $cleanText = ($ln.Text -replace '[\x00-\x1F]', ' ').Trim()
      if (-not $cleanText) { continue }
      $out += [pscustomobject]@{ text=$cleanText; x=[int]$minX; y=[int]$minY; w=[int]($maxX-$minX); h=[int]($maxY-$minY) }
    }
    $json = ConvertTo-Json -InputObject $out -Compress
    if (-not $json) { $json = '[]' }
    if ($json.StartsWith('{')) { $json = '[' + $json + ']' }
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
  } catch {
    [Console]::Out.WriteLine('[]')
    [Console]::Out.Flush()
  }
}
".Trim();

        string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
        _proc = Process.Start(new ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments = $"-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand {encoded}",
            UseShellExecute = false,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8
        })!;

        _stdin = _proc.StandardInput;
        _stdout = _proc.StandardOutput;
        string? ready = _stdout.ReadLine();
        if (ready != "READY")
            throw new InvalidOperationException($"WinRT OCR worker failed to initialize (got: {ready})");
    }

    public List<OcrLineItem> RecognizeFile(string bmpPath)
    {
        lock (_sync)
        {
            EnsureStarted();
            _stdin!.WriteLine(bmpPath);
            _stdin.Flush();
            var readTask = _stdout!.ReadLineAsync();
            if (!readTask.Wait(4000))
            {
                Dispose();
                return new();
            }
            string? json = readTask.Result;
            if (string.IsNullOrWhiteSpace(json)) return new();
            var sanitized = new string(json.Where(c => c >= ' ').ToArray());
            return JsonSerializer.Deserialize<List<OcrLineItem>>(sanitized) ?? new();
        }
    }

    public void Dispose()
    {
        try
        {
            if (_proc != null && !_proc.HasExited)
            {
                _stdin?.WriteLine("EXIT");
                _proc.WaitForExit(500);
                if (!_proc.HasExited) _proc.Kill();
            }
        }
        catch { }
        finally
        {
            _proc?.Dispose();
            _proc = null;
        }
    }
}

internal sealed class ActionStep
{
    [JsonPropertyName("op")] public string Op { get; set; } = "";
    [JsonPropertyName("id")] public int? Id { get; set; }
    [JsonPropertyName("x")] public int? X { get; set; }
    [JsonPropertyName("y")] public int? Y { get; set; }
    [JsonPropertyName("button")] public string? Button { get; set; }
    [JsonPropertyName("text")] public string? Text { get; set; }
    [JsonPropertyName("keys")] public List<string>? Keys { get; set; }
    [JsonPropertyName("delta")] public int? Delta { get; set; }
    [JsonPropertyName("title_contains")] public string? TitleContains { get; set; }
    [JsonPropertyName("app")] public string? App { get; set; }
    [JsonPropertyName("args")] public string? Args { get; set; }
    [JsonPropertyName("ms")] public int? Ms { get; set; }
}

internal sealed class ActRequest
{
    [JsonPropertyName("actions")] public List<ActionStep>? Actions { get; set; }
    [JsonPropertyName("allow_high_risk")] public bool AllowHighRisk { get; set; }
    [JsonPropertyName("show_overlay")] public bool ShowOverlay { get; set; } = true;
}

internal sealed class ActOneRequest
{
    [JsonPropertyName("action")] public ActionStep? Action { get; set; }
    [JsonPropertyName("allow_high_risk")] public bool AllowHighRisk { get; set; }
    [JsonPropertyName("show_overlay")] public bool ShowOverlay { get; set; } = true;
}

internal sealed class OverlayRequest
{
    [JsonPropertyName("items")] public List<OverlayItem>? Items { get; set; }
    [JsonPropertyName("append")] public bool Append { get; set; } = true;
    [JsonPropertyName("ttl_ms")] public int TtlMs { get; set; } = 3500;
}

internal sealed class PrivacyRequest
{
    [JsonPropertyName("patterns")] public List<string>? Patterns { get; set; }
}

internal sealed class ClipboardRequest
{
    [JsonPropertyName("text")] public string? Text { get; set; }
}

internal sealed class WindowManageRequest
{
    [JsonPropertyName("action")] public string Action { get; set; } = "focus";
    [JsonPropertyName("title_contains")] public string TitleContains { get; set; } = "";
}

internal sealed class FindClickRequest
{
    [JsonPropertyName("query")] public string Query { get; set; } = "";
    [JsonPropertyName("button")] public string? Button { get; set; }
    [JsonPropertyName("invoke_first")] public bool InvokeFirst { get; set; } = true;
    [JsonPropertyName("ocr_fallback")] public bool OcrFallback { get; set; } = true;
    [JsonPropertyName("allow_high_risk")] public bool AllowHighRisk { get; set; }
    [JsonPropertyName("double_click")] public bool DoubleClick { get; set; }
    [JsonPropertyName("hover")] public bool Hover { get; set; }
}

internal sealed class TypeIntoRequest
{
    [JsonPropertyName("query")] public string Query { get; set; } = "";
    [JsonPropertyName("text")] public string Text { get; set; } = "";
    [JsonPropertyName("submit")] public bool Submit { get; set; }
    [JsonPropertyName("allow_high_risk")] public bool AllowHighRisk { get; set; }
}

internal sealed class LaunchAnyRequest
{
    [JsonPropertyName("query")] public string Query { get; set; } = "";
}

internal sealed class WaitForRequest
{
    [JsonPropertyName("window_contains")] public string? WindowContains { get; set; }
    [JsonPropertyName("text_contains")] public string? TextContains { get; set; }
    [JsonPropertyName("timeout_ms")] public int TimeoutMs { get; set; } = 6000;
    [JsonPropertyName("poll_ms")] public int PollMs { get; set; } = 250;
}

internal sealed class VoiceStartRequest
{
    [JsonPropertyName("mode")] public string? Mode { get; set; }
    [JsonPropertyName("wake_word")] public string? WakeWord { get; set; }
    [JsonPropertyName("speak_replies")] public bool? SpeakReplies { get; set; }
    [JsonPropertyName("voice")] public string? Voice { get; set; }
    [JsonPropertyName("rate")] public int? Rate { get; set; }
    [JsonPropertyName("device_index")] public int? DeviceIndex { get; set; }
    [JsonPropertyName("show_hud")] public bool? ShowHud { get; set; }
}

internal sealed class VoiceSpeakRequest
{
    [JsonPropertyName("text")] public string? Text { get; set; }
    [JsonPropertyName("interrupt")] public bool Interrupt { get; set; } = true;
    [JsonPropertyName("voice")] public string? Voice { get; set; }
    [JsonPropertyName("rate")] public int? Rate { get; set; }
}

internal sealed class VoiceInjectRequest
{
    [JsonPropertyName("text")] public string? Text { get; set; }
    [JsonPropertyName("confidence")] public double Confidence { get; set; } = 0.99;
}

internal sealed class VoiceHudRequest
{
    [JsonPropertyName("visible")] public bool? Visible { get; set; }
    [JsonPropertyName("state")] public string? State { get; set; }
    [JsonPropertyName("text")] public string? Text { get; set; }
}

internal sealed class VoiceTestTranscribeRequest
{
    [JsonPropertyName("text")] public string? Text { get; set; }
}

internal sealed class VoiceEventItem
{
    public long Seq { get; set; }
    public string Type { get; set; } = "";
    public string Text { get; set; } = "";
    public double Confidence { get; set; }
    public string Grammar { get; set; } = "";
    public long TranscribeMs { get; set; }
    public long Ts { get; set; }
}

internal sealed class VoiceHudForm : Form
{
    private readonly Func<int> _getLevel;
    private readonly Func<bool> _isListening;
    private readonly Action _onToggleMic;
    private readonly Action _onStop;
    private readonly System.Windows.Forms.Timer _animTimer;

    private string _state = "paused";
    private string _text = "Voice Pilot ready";
    private bool _dragging = false;
    private Point _dragStart;
    private Point _formStart;

    private static readonly Rectangle MicBtnRect = new(406, 10, 68, 32);
    private static readonly Rectangle StopBtnRect = new(482, 10, 68, 32);

    public VoiceHudForm(Func<int> getLevel, Func<bool> isListening, Action onToggleMic, Action onStop)
    {
        _getLevel = getLevel;
        _isListening = isListening;
        _onToggleMic = onToggleMic;
        _onStop = onStop;

        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        DoubleBuffered = true;
        BackColor = Color.FromArgb(9, 14, 25);
        Width = 560;
        Height = 52;
        StartPosition = FormStartPosition.Manual;

        var wa = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1920, 1040);
        Location = new Point(wa.Left + (wa.Width - Width) / 2, wa.Top + 12);

        _animTimer = new System.Windows.Forms.Timer { Interval = 50 };
        _animTimer.Tick += (_, _) => { if (Visible) Invalidate(); };
        _animTimer.Start();
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= Native.WS_EX_TOPMOST | Native.WS_EX_NOACTIVATE | Native.WS_EX_TOOLWINDOW;
            return cp;
        }
    }

    public void UpdateHud(string state, string text, bool? visible = null)
    {
        if (IsDisposed) return;
        if (InvokeRequired) { BeginInvoke(() => UpdateHud(state, text, visible)); return; }
        if (!string.IsNullOrWhiteSpace(state)) _state = state.Trim().ToLowerInvariant();
        if (text != null) _text = text;
        if (visible == true && !Visible) Show();
        else if (visible == false && Visible) Hide();
        Invalidate();
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        if (MicBtnRect.Contains(e.Location)) { Task.Run(_onToggleMic); return; }
        if (StopBtnRect.Contains(e.Location)) { Task.Run(_onStop); return; }
        _dragging = true;
        _dragStart = Cursor.Position;
        _formStart = Location;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (_dragging)
        {
            var cur = Cursor.Position;
            Location = new Point(_formStart.X + (cur.X - _dragStart.X), _formStart.Y + (cur.Y - _dragStart.Y));
        }
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        _dragging = false;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.None;
        g.TextRenderingHint = TextRenderingHint.SingleBitPerPixelGridFit;

        Color accent = _state switch
        {
            "hearing" or "done" => Color.FromArgb(0, 240, 140),
            "transcribing" => Color.FromArgb(255, 166, 32),
            "speaking" => Color.FromArgb(190, 110, 255),
            "stopped" or "error" => Color.FromArgb(255, 70, 85),
            "paused" => Color.FromArgb(120, 140, 170),
            _ => Color.FromArgb(0, 229, 255)
        };

        using var borderPen = new Pen(accent, 2f);
        g.DrawRectangle(borderPen, 1, 1, Width - 3, Height - 3);

        // 12-bar live mic level visualizer
        int level = _getLevel();
        for (int i = 0; i < 12; i++)
        {
            int threshold = (i + 1) * 8;
            bool active = level >= threshold;
            int barH = Math.Clamp(6 + (active ? (i * 2 + 4) : 2), 4, 30);
            int bx = 12 + i * 7;
            int by = (Height - barH) / 2;
            using var br = new SolidBrush(active ? accent : Color.FromArgb(30, 42, 66));
            g.FillRectangle(br, bx, by, 5, barH);
        }

        using var badgeFont = new Font("Consolas", 8.5f, FontStyle.Bold);
        using var textFont = new Font("Segoe UI", 9.5f, FontStyle.Bold);
        using var accentBrush = new SolidBrush(accent);
        using var textBrush = new SolidBrush(Color.FromArgb(236, 244, 255));

        g.DrawString(_state.ToUpperInvariant(), badgeFont, accentBrush, 102, 7);
        string line = string.IsNullOrWhiteSpace(_text) ? "Speak any command..." : _text;
        if (line.Length > 42) line = line[..39] + "...";
        g.DrawString(line, textFont, textBrush, 102, 23);

        bool listening = _isListening();
        using var micBg = new SolidBrush(listening ? Color.FromArgb(0, 180, 110) : Color.FromArgb(30, 50, 80));
        using var stopBg = new SolidBrush(Color.FromArgb(215, 45, 65));
        using var whiteBr = new SolidBrush(Color.White);
        using var btnFont = new Font("Segoe UI", 8.5f, FontStyle.Bold);
        var sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };

        g.FillRectangle(micBg, MicBtnRect);
        g.DrawString(listening ? "MIC ON" : "MIC", btnFont, whiteBr, MicBtnRect, sf);

        g.FillRectangle(stopBg, StopBtnRect);
        g.DrawString("STOP", btnFont, whiteBr, StopBtnRect, sf);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _animTimer.Dispose();
        base.Dispose(disposing);
    }
}

internal sealed class WhisperVoiceEngine : IDisposable
{
    private static readonly HashSet<string> StopWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "stop", "abort", "cancel", "freeze", "emergency stop"
    };

    private static readonly HashSet<string> AllowedSingleWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "stop", "abort", "cancel", "freeze", "copy", "paste", "cut", "undo", "redo", "save",
        "mute", "unmute", "play", "pause", "refresh", "reload", "maximize", "minimize", "restore",
        "screenshot", "louder", "quieter", "emoji"
    };

    private static readonly HashSet<string> NoiseFillers = new(StringComparer.OrdinalIgnoreCase)
    {
        "blank_audio", "silence", "music", "applause", "laughter", "thank you", "thanks for watching",
        "thanks for watching!", "you", "the", "uh", "um", "hmm", "huh", "oh", "ah", "so", "and",
        "bye", "bye.", "okay", "ok", "has", "a", "i", "it", "is", "what", "why"
    };

    private readonly object _lock = new();
    private readonly SemaphoreSlim _sttGate = new(1, 1);
    private readonly Action<string, string, bool?> _hud;
    private readonly Action<string> _onEmergencyStop;
    private readonly List<VoiceEventItem> _events = new();
    private TaskCompletionSource<bool> _waiter = new(TaskCreationOptions.RunContinuationsAsynchronously);

    private WhisperFactory? _factory;
    private WhisperProcessor? _processor;
    private NAudio.Wave.WaveIn? _waveIn;
    private readonly SpeechSynthesizer _synth = new();

    private string _modelPath = "";
    private bool _modelLoaded = false;
    private string _modelError = "";

    private long _seq = 0;
    private bool _listening = false;
    private bool _micAvailable = NAudio.Wave.WaveIn.DeviceCount > 0;
    private string _micError = "";
    private int _deviceIndex = 0;
    private string _mode = "live"; // "live" | "wake" | "ptt"
    private string _wakeWord = "velocity";
    private bool _speakReplies = true;
    private bool _showHud = true;
    private string _voiceName = "";
    private int _rate = 1;
    private List<string> _availableVoices = new();

    private volatile int _audioLevel = 0;
    private volatile bool _isSpeaking = false;
    private long _muteUntilTick = 0;
    private volatile bool _pttHeld = false;
    private long _pttReleasedTick = 0;

    private readonly Queue<byte[]> _preRoll = new();
    private readonly MemoryStream _uttStream = new();
    private bool _inSpeech = false;
    private double _noiseFloor = 0.008;
    private long _lastSpeechTick = 0;
    private long _speechStartTick = 0;

    public WhisperVoiceEngine(Action<string, string, bool?> hud, Action<string> onEmergencyStop)
    {
        _hud = hud;
        _onEmergencyStop = onEmergencyStop;
        _modelPath = ResolveModelPath();

        try
        {
            _synth.SetOutputToDefaultAudioDevice();
            _availableVoices = _synth.GetInstalledVoices()
                .Where(v => v.Enabled)
                .Select(v => v.VoiceInfo.Name)
                .ToList();
            _voiceName = _availableVoices.FirstOrDefault() ?? "";
            _synth.SpeakStarted += (_, _) => { _isSpeaking = true; };
            _synth.SpeakCompleted += (_, _) =>
            {
                _isSpeaking = false;
                _muteUntilTick = Environment.TickCount64 + 450;
                if (_listening && _showHud) _hud("listening", $"Listening ({_mode})...", true);
            };
        }
        catch (Exception ex)
        {
            _availableVoices = new List<string>();
            _micError = ex.Message;
        }
    }

    public int AudioLevel => _audioLevel;
    public bool IsListening => _listening;

    private static string ResolveModelPath()
    {
        string c1 = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "models", "ggml-base.en-q5_1.bin"));
        if (File.Exists(c1)) return c1;
        string c2 = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "models", "ggml-base.en-q5_1.bin"));
        if (File.Exists(c2)) return c2;
        return c1;
    }

    public static List<object> GetInputDevices()
    {
        var list = new List<object>();
        int count = NAudio.Wave.WaveIn.DeviceCount;
        for (int i = 0; i < count; i++)
        {
            try
            {
                var caps = NAudio.Wave.WaveIn.GetCapabilities(i);
                list.Add(new { index = i, name = caps.ProductName, channels = caps.Channels });
            }
            catch { }
        }
        return list;
    }

    public void UpdatePttState(bool held)
    {
        if (held) _pttHeld = true;
        else if (_pttHeld) { _pttHeld = false; _pttReleasedTick = Environment.TickCount64; }
    }

    private void EnsureWhisperLoaded()
    {
        if (_processor != null) return;
        lock (_lock)
        {
            if (_processor != null) return;
            _modelPath = ResolveModelPath();
            if (!File.Exists(_modelPath))
            {
                _modelLoaded = false;
                _modelError = $"Whisper model not found at {_modelPath}. Run scripts/setup.ps1.";
                throw new FileNotFoundException(_modelError);
            }
            _factory = WhisperFactory.FromPath(_modelPath);
            int threads = Math.Clamp(Environment.ProcessorCount / 2, 2, 6);
            _processor = _factory.CreateBuilder()
                .WithLanguage("en")
                .WithThreads(threads)
                .WithNoContext()
                .WithSingleSegment()
                .WithPrompt("Open chrome, open calculator, open notepad, click, scroll down, snap left, snap right, copy, paste, undo, volume up, volume down, mute, read screen, search youtube, stop, Velocity.")
                .Build();
            _modelLoaded = true;
            _modelError = "";
        }
    }

    public object GetStatus()
    {
        var devices = GetInputDevices();
        _micAvailable = devices.Count > 0;
        lock (_lock)
        {
            return new
            {
                ok = true,
                engine = "whisper.net",
                model = File.Exists(_modelPath) ? Path.GetFileName(_modelPath) : "missing",
                model_ready = _modelLoaded || File.Exists(_modelPath),
                model_error = _modelError,
                listening = _listening,
                mic_available = _micAvailable,
                mic_error = _micError,
                device_index = _deviceIndex,
                input_devices = devices,
                audio_level = _audioLevel,
                mode = _mode,
                wake_word = _wakeWord,
                speak_replies = _speakReplies,
                show_hud = _showHud,
                voice = _voiceName,
                rate = _rate,
                recognizer = "Whisper base.en-q5_1 (Neural Offline)",
                voices = _availableVoices,
                speaking = _isSpeaking,
                ptt_held = _pttHeld,
                last_seq = _seq
            };
        }
    }

    public object StartListening(VoiceStartRequest req)
    {
        lock (_lock)
        {
            if (!string.IsNullOrWhiteSpace(req.Mode))
            {
                string m = req.Mode.Trim().ToLowerInvariant();
                if (m is "live" or "wake" or "ptt") _mode = m;
            }
            if (!string.IsNullOrWhiteSpace(req.WakeWord))
                _wakeWord = req.WakeWord.Trim().ToLowerInvariant();
            if (req.SpeakReplies.HasValue)
                _speakReplies = req.SpeakReplies.Value;
            if (req.ShowHud.HasValue)
                _showHud = req.ShowHud.Value;
            if (!string.IsNullOrWhiteSpace(req.Voice))
                _voiceName = req.Voice.Trim();
            if (req.Rate.HasValue)
                _rate = Math.Clamp(req.Rate.Value, -5, 5);
            if (req.DeviceIndex.HasValue && req.DeviceIndex.Value >= 0 && req.DeviceIndex.Value < NAudio.Wave.WaveIn.DeviceCount)
            {
                if (_listening && _deviceIndex != req.DeviceIndex.Value) StopAudioCaptureLocked();
                _deviceIndex = req.DeviceIndex.Value;
            }
        }

        try
        {
            EnsureWhisperLoaded();
            lock (_lock)
            {
                StartAudioCaptureLocked();
                _listening = true;
                _micAvailable = true;
                _micError = "";
            }
        }
        catch (Exception ex)
        {
            lock (_lock)
            {
                _micAvailable = NAudio.Wave.WaveIn.DeviceCount > 0;
                _micError = ex.Message;
                _listening = false;
            }
            return GetStatus();
        }

        if (_showHud)
            _hud("listening", $"Whisper LIVE ({_mode}) — Speak any command", true);
        EnqueueEvent("status", $"listening:{_mode}", 1.0, "whisper", 0);
        return GetStatus();
    }

    public object StopListening()
    {
        lock (_lock)
        {
            StopAudioCaptureLocked();
            _listening = false;
            _audioLevel = 0;
        }
        StopSpeaking();
        _hud("paused", "Voice Pilot paused", false);
        EnqueueEvent("status", "stopped", 1.0, "system", 0);
        return GetStatus();
    }

    private void StartAudioCaptureLocked()
    {
        if (_waveIn != null) return;
        if (NAudio.Wave.WaveIn.DeviceCount <= 0)
            throw new InvalidOperationException("No Windows audio capture device (microphone) found.");

        _preRoll.Clear();
        _uttStream.SetLength(0);
        _inSpeech = false;
        _noiseFloor = 0.008;

        _waveIn = new NAudio.Wave.WaveIn
        {
            DeviceNumber = Math.Clamp(_deviceIndex, 0, NAudio.Wave.WaveIn.DeviceCount - 1),
            WaveFormat = new WaveFormat(16000, 16, 1),
            BufferMilliseconds = 50
        };
        _waveIn.DataAvailable += OnAudioData;
        _waveIn.RecordingStopped += (_, ev) =>
        {
            if (ev.Exception != null) _micError = ev.Exception.Message;
        };
        _waveIn.StartRecording();
    }

    private void StopAudioCaptureLocked()
    {
        if (_waveIn != null)
        {
            try { _waveIn.StopRecording(); } catch { }
            try { _waveIn.Dispose(); } catch { }
            _waveIn = null;
        }
        _preRoll.Clear();
        _uttStream.SetLength(0);
        _inSpeech = false;
    }

    private void OnAudioData(object? sender, WaveInEventArgs e)
    {
        if (e.BytesRecorded <= 1) return;

        double sumSq = 0;
        int samples = e.BytesRecorded / 2;
        for (int i = 0; i < samples; i++)
        {
            short s = BitConverter.ToInt16(e.Buffer, i * 2);
            double norm = s / 32768.0;
            sumSq += norm * norm;
        }
        double rms = Math.Sqrt(sumSq / Math.Max(1, samples));
        int level = (int)Math.Clamp(rms * 380.0, 0, 100);
        _audioLevel = (int)(_audioLevel * 0.45 + level * 0.55);

        long now = Environment.TickCount64;
        if (!_listening || _isSpeaking || now < _muteUntilTick)
        {
            _inSpeech = false;
            _uttStream.SetLength(0);
            _preRoll.Clear();
            return;
        }

        byte[] chunk = new byte[e.BytesRecorded];
        Buffer.BlockCopy(e.Buffer, 0, chunk, 0, e.BytesRecorded);

        if (_mode == "ptt")
        {
            bool activePtt = _pttHeld || (now - _pttReleasedTick) <= 250;
            if (activePtt)
            {
                if (!_inSpeech)
                {
                    _inSpeech = true;
                    _speechStartTick = now;
                    _uttStream.SetLength(0);
                    if (_showHud) _hud("hearing", "PTT Hearing you...", true);
                }
                _uttStream.Write(chunk, 0, chunk.Length);
                if (_uttStream.Length >= 16000 * 2 * 10) FlushUtterance();
            }
            else if (_inSpeech)
            {
                FlushUtterance();
            }
            return;
        }

        double threshold = Math.Max(0.015, _noiseFloor * 2.4);
        if (rms >= threshold)
        {
            if (!_inSpeech)
            {
                _inSpeech = true;
                _speechStartTick = now;
                _uttStream.SetLength(0);
                while (_preRoll.Count > 0)
                {
                    var pre = _preRoll.Dequeue();
                    _uttStream.Write(pre, 0, pre.Length);
                }
                if (_showHud) _hud("hearing", "Hearing you...", true);
                EnqueueEvent("hypothesis", "...", Math.Round(rms, 3), "vad", 0);
            }
            _lastSpeechTick = now;
            _uttStream.Write(chunk, 0, chunk.Length);
            if ((now - _speechStartTick) >= 9500) FlushUtterance();
        }
        else
        {
            _noiseFloor = _noiseFloor * 0.96 + rms * 0.04;
            if (_inSpeech)
            {
                _uttStream.Write(chunk, 0, chunk.Length);
                if ((now - _lastSpeechTick) >= 550) FlushUtterance();
            }
            else
            {
                _preRoll.Enqueue(chunk);
                while (_preRoll.Count > 6) _preRoll.Dequeue();
            }
        }
    }

    private void FlushUtterance()
    {
        byte[] pcm = _uttStream.ToArray();
        _uttStream.SetLength(0);
        _preRoll.Clear();
        _inSpeech = false;

        // Require at least 250ms of 16kHz 16-bit mono audio (8000 bytes)
        if (pcm.Length < 8000)
        {
            if (_listening && _showHud) _hud("listening", $"Whisper LIVE ({_mode}) — Speak any command", true);
            return;
        }

        float[] floatSamples = Pcm16ToFloat(pcm, pcm.Length);
        _ = Task.Run(() => TranscribeAndEmitAsync(floatSamples));
    }

    private static float[] Pcm16ToFloat(byte[] pcm, int byteCount)
    {
        int count = byteCount / 2;
        float[] res = new float[count];
        for (int i = 0; i < count; i++)
            res[i] = BitConverter.ToInt16(pcm, i * 2) / 32768f;
        return res;
    }

    private async Task TranscribeAndEmitAsync(float[] floatSamples)
    {
        if (!_listening) return;
        await _sttGate.WaitAsync();
        try
        {
            if (!_listening || _processor == null) return;
            if (_showHud) _hud("transcribing", "Whisper transcribing...", true);
            var sw = Stopwatch.StartNew();
            var sb = new StringBuilder();
            await foreach (var seg in _processor.ProcessAsync(floatSamples))
            {
                if (!string.IsNullOrWhiteSpace(seg.Text)) sb.Append(seg.Text).Append(' ');
            }
            sw.Stop();

            string? clean = CleanWhisperTranscript(sb.ToString());
            if (clean == null)
            {
                if (_listening && _showHud) _hud("listening", $"Whisper LIVE ({_mode}) — Speak any command", true);
                return;
            }

            string? filtered = ApplyModeAndWakeFilter(clean);
            if (filtered == null)
            {
                if (_listening && _showHud) _hud("listening", $"Say \"{ _wakeWord } ...\"", true);
                return;
            }

            if (StopWords.Contains(filtered))
            {
                _onEmergencyStop("voice_stop");
                StopSpeaking();
                if (_showHud) _hud("stopped", $"VOICE STOP ({sw.ElapsedMilliseconds}ms)", true);
            }
            else if (_showHud)
            {
                _hud("done", $"\"{filtered}\" ({sw.ElapsedMilliseconds}ms)", true);
            }

            EnqueueEvent("final", filtered, 0.95, "whisper.base.en", sw.ElapsedMilliseconds);
        }
        catch (Exception ex)
        {
            _modelError = ex.Message;
        }
        finally
        {
            _sttGate.Release();
        }
    }

    private static string? CleanWhisperTranscript(string raw)
    {
        string s = Regex.Replace(raw ?? "", @"\[[^\]]*\]|\([^\)]*\)|\*[^\*]*\*", " ");
        s = Regex.Replace(s, @"\s+", " ").Trim().Trim('.', ',', '!', '?', ';', ':').Trim();
        if (string.IsNullOrWhiteSpace(s) || s.Length < 2) return null;
        if (NoiseFillers.Contains(s)) return null;
        if (!s.Contains(' ') && s.Length <= 3 && !AllowedSingleWords.Contains(s)) return null;
        if (s.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length == 1 && !AllowedSingleWords.Contains(s))
        {
            // Keep longer single words only if >= 5 chars (unlikely mic artifact), reject short noise words
            if (s.Length < 5) return null;
        }
        return s;
    }

    private string? ApplyModeAndWakeFilter(string raw)
    {
        string txt = raw.Trim();
        if (StopWords.Contains(txt)) return txt;

        string mode;
        string wake;
        lock (_lock) { mode = _mode; wake = _wakeWord; }
        if (mode != "wake") return txt;

        string lower = txt.ToLowerInvariant();
        foreach (string p in new[] { $"hey {wake}, ", $"hey {wake} ", $"okay {wake} ", $"{wake}, ", $"{wake} " })
        {
            if (lower.StartsWith(p, StringComparison.Ordinal))
            {
                string rest = txt[p.Length..].Trim();
                return string.IsNullOrEmpty(rest) ? null : rest;
            }
        }
        return null;
    }

    public async Task<object> TestTranscribeAsync(string text)
    {
        string clean = (text ?? "").Trim();
        if (string.IsNullOrEmpty(clean)) return new { ok = false, error = "text is required" };
        EnsureWhisperLoaded();

        byte[] pcmBytes;
        using (var synth = new SpeechSynthesizer())
        using (var ms = new MemoryStream())
        {
            synth.SetOutputToAudioStream(ms, new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
            synth.Rate = 0;
            synth.Speak(clean);
            pcmBytes = ms.ToArray();
        }

        // Pad 200ms silence on either side so Whisper decodes cleanly
        int padSamples = 3200;
        float[] audio = Pcm16ToFloat(pcmBytes, pcmBytes.Length);
        float[] padded = new float[padSamples + audio.Length + padSamples];
        Array.Copy(audio, 0, padded, padSamples, audio.Length);

        await _sttGate.WaitAsync();
        try
        {
            var sw = Stopwatch.StartNew();
            var sb = new StringBuilder();
            await foreach (var seg in _processor!.ProcessAsync(padded))
            {
                if (!string.IsNullOrWhiteSpace(seg.Text)) sb.Append(seg.Text).Append(' ');
            }
            sw.Stop();
            string transcript = CleanWhisperTranscript(sb.ToString()) ?? sb.ToString().Trim();
            return new { ok = true, input_text = clean, transcript, transcribe_ms = sw.ElapsedMilliseconds, model = Path.GetFileName(_modelPath) };
        }
        finally
        {
            _sttGate.Release();
        }
    }

    public object InjectUtterance(string text, double confidence = 0.99)
    {
        string clean = (text ?? "").Trim();
        if (string.IsNullOrEmpty(clean)) return new { ok = false, error = "text is required" };
        if (StopWords.Contains(clean))
        {
            _onEmergencyStop("voice_stop");
            StopSpeaking();
        }
        long seq = EnqueueEvent("final", clean, Math.Clamp(confidence, 0.0, 1.0), "injected", 0);
        return new { ok = true, seq, text = clean };
    }

    public object Speak(string text, bool interrupt = true, string? voice = null, int? rate = null)
    {
        string clean = (text ?? "").Trim();
        if (string.IsNullOrEmpty(clean)) return new { ok = true, spoke = false };
        try
        {
            if (interrupt) _synth.SpeakAsyncCancelAll();
            string targetVoice = !string.IsNullOrWhiteSpace(voice) ? voice.Trim() : _voiceName;
            if (!string.IsNullOrEmpty(targetVoice))
            {
                try { _synth.SelectVoice(targetVoice); } catch { }
            }
            _synth.Rate = Math.Clamp(rate ?? _rate, -5, 5);
            _isSpeaking = true;
            _synth.SpeakAsync(clean);
            return new { ok = true, spoke = true, chars = clean.Length, voice = targetVoice };
        }
        catch (Exception ex)
        {
            _isSpeaking = false;
            return new { ok = false, spoke = false, error = ex.Message };
        }
    }

    public void StopSpeaking()
    {
        try { _synth.SpeakAsyncCancelAll(); } catch { }
        _isSpeaking = false;
        _muteUntilTick = Environment.TickCount64 + 150;
    }

    private long EnqueueEvent(string type, string text, double confidence, string grammar, long transcribeMs)
    {
        TaskCompletionSource<bool> prevWaiter;
        long seq;
        lock (_lock)
        {
            seq = ++_seq;
            _events.Add(new VoiceEventItem
            {
                Seq = seq,
                Type = type,
                Text = text,
                Confidence = confidence,
                Grammar = grammar,
                TranscribeMs = transcribeMs,
                Ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            });
            if (_events.Count > 100) _events.RemoveRange(0, _events.Count - 100);
            prevWaiter = _waiter;
            _waiter = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        }
        prevWaiter.TrySetResult(true);
        return seq;
    }

    public async Task<object> WaitForEventsAsync(long sinceSeq, int timeoutMs)
    {
        List<VoiceEventItem> immediate;
        Task waitTask;
        long currentSeq;
        lock (_lock)
        {
            immediate = _events.Where(e => e.Seq > sinceSeq).ToList();
            currentSeq = _seq;
            waitTask = _waiter.Task;
        }
        if (immediate.Count > 0) return new { ok = true, last_seq = currentSeq, events = immediate };
        await Task.WhenAny(waitTask, Task.Delay(Math.Clamp(timeoutMs, 100, 15000)));
        lock (_lock) return new { ok = true, last_seq = _seq, events = _events.Where(e => e.Seq > sinceSeq).ToList() };
    }

    public void Dispose()
    {
        try
        {
            StopListening();
            _processor?.Dispose();
            _factory?.Dispose();
            _synth.Dispose();
        }
        catch { }
    }
}

internal sealed record AppEntry(string Name, string Target, string Args, string Kind);

internal static class AppIndex
{
    private static readonly object _lock = new();
    private static List<AppEntry> _entries = new();
    private static long _lastScanTick = 0;

    private static readonly (string name, string target, string args)[] Builtins = new[]
    {
        ("notepad", "notepad.exe", ""),
        ("calculator", "calc.exe", ""),
        ("paint", "mspaint.exe", ""),
        ("command prompt", "cmd.exe", ""),
        ("cmd", "cmd.exe", ""),
        ("powershell", "powershell.exe", ""),
        ("terminal", "wt.exe", ""),
        ("windows terminal", "wt.exe", ""),
        ("file explorer", "explorer.exe", ""),
        ("explorer", "explorer.exe", ""),
        ("task manager", "taskmgr.exe", ""),
        ("control panel", "control.exe", ""),
        ("snipping tool", "snippingtool.exe", ""),
        ("chrome", "chrome.exe", ""),
        ("google chrome", "chrome.exe", ""),
        ("edge", "msedge.exe", ""),
        ("microsoft edge", "msedge.exe", ""),
        ("browser", "msedge.exe", ""),
        ("downloads", "explorer.exe", "shell:Downloads"),
        ("documents", "explorer.exe", "shell:Personal"),
        ("pictures", "explorer.exe", "shell:My Pictures"),
        ("desktop", "explorer.exe", "shell:Desktop"),
        ("recycle bin", "explorer.exe", "shell:RecycleBinFolder"),
        ("settings", "ms-settings:", ""),
        ("wifi settings", "ms-settings:network-wifi", ""),
        ("bluetooth settings", "ms-settings:bluetooth", ""),
        ("sound settings", "ms-settings:sound", ""),
        ("display settings", "ms-settings:display", ""),
        ("windows update", "ms-settings:windowsupdate", ""),
        ("apps settings", "ms-settings:appsfeatures", ""),
        ("device manager", "devmgmt.msc", ""),
        ("vs code", "code", ""),
        ("visual studio code", "code", "")
    };

    public static List<AppEntry> GetAll(bool forceRefresh = false)
    {
        lock (_lock)
        {
            long now = Environment.TickCount64;
            if (!forceRefresh && _entries.Count > 0 && (now - _lastScanTick) < 120000)
                return _entries;

            var map = new Dictionary<string, AppEntry>(StringComparer.OrdinalIgnoreCase);
            foreach (var b in Builtins)
                map[b.name] = new AppEntry(b.name, b.target, b.args, "builtin");

            string[] dirs = new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms),
                Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)
            };
            foreach (string dir in dirs)
            {
                if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) continue;
                try
                {
                    foreach (string lnk in Directory.EnumerateFiles(dir, "*.lnk", SearchOption.AllDirectories))
                    {
                        string name = Path.GetFileNameWithoutExtension(lnk).Trim();
                        if (string.IsNullOrEmpty(name)) continue;
                        string lower = name.ToLowerInvariant();
                        if (lower.Contains("uninstall") || lower.Contains("readme") || lower.Contains("help")) continue;
                        if (!map.ContainsKey(name))
                            map[name] = new AppEntry(name, lnk, "", "shortcut");
                    }
                }
                catch { }
            }

            _entries = map.Values.OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase).ToList();
            _lastScanTick = now;
            return _entries;
        }
    }

    public static int ScoreMatch(string query, string candidate)
    {
        string q = Regex.Replace((query ?? "").ToLowerInvariant(), @"[^a-z0-9\s]", " ").Trim();
        string c = Regex.Replace((candidate ?? "").ToLowerInvariant(), @"[^a-z0-9\s]", " ").Trim();
        if (string.IsNullOrEmpty(q) || string.IsNullOrEmpty(c)) return 0;
        if (c.Equals(q, StringComparison.Ordinal)) return 100;
        if (c.StartsWith(q, StringComparison.Ordinal)) return 88;
        if (Regex.IsMatch(c, $@"\b{Regex.Escape(q)}\b")) return 80;
        if (c.Contains(q, StringComparison.Ordinal)) return 68;
        var qt = q.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var ct = c.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToHashSet();
        if (qt.Length > 0 && ct.Count > 0)
        {
            int hits = qt.Count(w => ct.Contains(w) || ct.Any(cw => cw.StartsWith(w)));
            if (hits == qt.Length) return 75;
            if (hits > 0) return 35 + (hits * 35 / qt.Length);
        }
        return 0;
    }

    public static (AppEntry? entry, int score) FindBest(string query)
    {
        var all = GetAll();
        AppEntry? best = null;
        int bestScore = 0;
        foreach (var item in all)
        {
            int sc = ScoreMatch(query, item.Name);
            if (sc > bestScore)
            {
                bestScore = sc;
                best = item;
            }
        }
        return bestScore >= 50 ? (best, bestScore) : (null, 0);
    }
}

internal static class Program
{
    private const int Port = 18765;
    private static readonly long StartTick = Environment.TickCount64;
    private static readonly int SelfPid = Environment.ProcessId;

    private static OverlayForm? _overlay;
    private static VoiceHudForm? _voiceHud;
    private static readonly ManualResetEventSlim _overlayReady = new(false);
    private static readonly WinRtOcrWorker _ocrWorker = new();
    private static readonly WhisperVoiceEngine _voice = new(
        (state, txt, visible) => _voiceHud?.UpdateHud(state, txt, visible),
        (reason) =>
        {
            _overrideTriggered = true;
            _overrideReason = reason;
            _armed = false;
            ShowHudBanner("VOICE EMERGENCY STOP", "red", 2500);
        });

    private static volatile bool _armed = false;
    private static volatile bool _overrideTriggered = false;
    private static volatile string _overrideReason = "";
    private static volatile bool _agentMoving = false;
    private static long _lastAgentMoveTick = 0;
    private static int _lastAgentX = 0;
    private static int _lastAgentY = 0;
    private static long _lastEscTick = 0;
    private static bool _prevEscDown = false;

    private static readonly object _cacheLock = new();
    private static readonly object _lumaLock = new();
    private static readonly object _privacyLock = new();
    private static readonly object _recordLock = new();
    private static HttpListener? _listener;
    private static Dictionary<int, UiElementInfo> _cachedElements = new();
    private static Dictionary<int, AutomationElement> _cachedAutoElements = new();
    private static List<string> _privacyPatterns = LoadInitialPrivacyPatterns();
    private static volatile bool _recording = false;
    private static bool _prevLeftDown = false;
    private static IntPtr _recordLastHwnd = IntPtr.Zero;
    private static readonly List<ActionStep> _recordedSteps = new();
    private static IntPtr _prevHwnd = IntPtr.Zero;
    private static Dictionary<string, UiElementInfo> _prevBySigKey = new();
    private static string _prevTreeHash = "";
    private static byte[]? _prevLuma = null;
    private static string _lastFrameHash = "";

    private static long _perceiveCount = 0;
    private static long _perceiveTotalMs = 0;
    private static long _ocrCount = 0;
    private static long _captureCount = 0;
    private static long _actionsExecuted = 0;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private static readonly Regex DestructiveCmdRegex = new(
        @"(rm\s+-rf|del\s+/[fsq]|rmdir\s+/s|format\s+[a-z]:|remove-item\s+.*-recurse|shutdown\s+/|reg\s+delete|cipher\s+/w|diskpart|bcdedit|powershell\s+.*-enc|mkfs\.|dd\s+if=)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex DestructiveUiRegex = new(
        @"(delete\s+permanently|empty\s+recycle\s+bin|confirm\s+transfer|send\s+money|wire\s+transfer|format\s+disk|erase\s+all|factory\s+reset)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly HashSet<string> BlockedApps = new(StringComparer.OrdinalIgnoreCase)
    {
        "diskpart", "diskpart.exe", "bcdedit", "bcdedit.exe", "cipher", "cipher.exe", "format", "format.com"
    };

    private static readonly HashSet<ControlType> MeaningfulControlTypes = new()
    {
        ControlType.Button, ControlType.Edit, ControlType.MenuItem, ControlType.TabItem,
        ControlType.Hyperlink, ControlType.CheckBox, ControlType.RadioButton, ControlType.ComboBox,
        ControlType.ListItem, ControlType.TreeItem, ControlType.Document, ControlType.DataItem,
        ControlType.Slider, ControlType.Text
    };

    public static void Main(string[] args)
    {
        try
        {
            if (!Native.SetProcessDpiAwarenessContext(new IntPtr(-4)))
                Native.SetProcessDPIAware();
        }
        catch { try { Native.SetProcessDPIAware(); } catch { } }

        var uiThread = new Thread(() =>
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            _overlay = new OverlayForm();
            _voiceHud = new VoiceHudForm(
                () => _voice.AudioLevel,
                () => _voice.IsListening,
                () =>
                {
                    if (_voice.IsListening) _voice.StopListening();
                    else _voice.StartListening(new VoiceStartRequest());
                },
                () =>
                {
                    _overrideTriggered = true;
                    _overrideReason = "hud_stop_click";
                    _armed = false;
                    _voice.StopSpeaking();
                    _voiceHud?.UpdateHud("stopped", "STOPPED", true);
                });
            _overlay.Shown += (_, _) => _overlayReady.Set();
            Application.Run(_overlay);
        }) { IsBackground = true };
        uiThread.SetApartmentState(ApartmentState.STA);
        uiThread.Start();
        _overlayReady.Wait(3000);

        new Thread(WatchdogLoop) { IsBackground = true }.Start();

        var listener = new HttpListener();
        _listener = listener;
        listener.Prefixes.Add($"http://127.0.0.1:{Port}/");
        listener.Start();
        Console.WriteLine($"[MaxVelocityDaemon] Listening on http://127.0.0.1:{Port} (PID {SelfPid})");

        using var cts = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); try { listener.Stop(); } catch { } };

        while (!cts.IsCancellationRequested)
        {
            try
            {
                var ctx = listener.GetContext();
                _ = Task.Run(() => HandleRequestAsync(ctx, cts));
            }
            catch (HttpListenerException) when (cts.IsCancellationRequested) { break; }
            catch (Exception ex) { Console.Error.WriteLine($"[MaxVelocityDaemon] Listener error: {ex.Message}"); }
        }

        _ocrWorker.Dispose();
        _voice.Dispose();
        try { _voiceHud?.BeginInvoke(() => _voiceHud.Dispose()); } catch { }
        try { listener.Stop(); } catch { }
        try { _overlay?.BeginInvoke(() => Application.Exit()); } catch { }
    }

    private static void WatchdogLoop()
    {
        while (true)
        {
            try
            {
                bool escDown = (Native.GetAsyncKeyState(Native.VK_ESCAPE) & 0x8000) != 0;
                if (escDown && !_prevEscDown)
                {
                    long now = Environment.TickCount64;
                    if (_lastEscTick > 0 && (now - _lastEscTick) <= 500)
                    {
                        _overrideTriggered = true;
                        _overrideReason = "double_escape_stop";
                        _armed = false;
                        _lastEscTick = 0;
                        ShowHudBanner("MAXIMUM VELOCITY STOPPED (ESC x2)", "red", 2500);
                    }
                    else _lastEscTick = now;
                }
                _prevEscDown = escDown;

                bool rAltDown = (Native.GetAsyncKeyState(0xA5) & 0x8000) != 0;
                bool pttChord = ((Native.GetAsyncKeyState(0x11) & 0x8000) != 0) &&
                                ((Native.GetAsyncKeyState(0x10) & 0x8000) != 0) &&
                                ((Native.GetAsyncKeyState(0x20) & 0x8000) != 0);
                _voice.UpdatePttState(rAltDown || pttChord);

                if (_armed && !_agentMoving)
                {
                    long now = Environment.TickCount64;
                    if (now - _lastAgentMoveTick > 45 && Native.GetCursorPos(out var pt))
                    {
                        int dx = pt.X - _lastAgentX;
                        int dy = pt.Y - _lastAgentY;
                        if ((dx * dx + dy * dy) > (45 * 45))
                        {
                            _overrideTriggered = true;
                            _overrideReason = "human_mouse_override";
                            _armed = false;
                            ShowHudBanner("HUMAN OVERRIDE DETECTED — PAUSED", "orange", 2500);
                        }
                    }
                }

                bool leftDown = (Native.GetAsyncKeyState(Native.VK_LBUTTON) & 0x8000) != 0;
                bool isRec;
                lock (_recordLock) isRec = _recording;
                if (isRec && leftDown && !_prevLeftDown && Native.GetCursorPos(out var clickPt))
                {
                    IntPtr fg = Native.GetForegroundWindow();
                    string winTitle = GetWindowTitle(fg);
                    Native.GetWindowThreadProcessId(fg, out uint fgPid);
                    string proc = "";
                    try { proc = Process.GetProcessById((int)fgPid).ProcessName; } catch { }

                    IntPtr ptWin = Native.WindowFromPoint(clickPt);
                    IntPtr ptRoot = ptWin != IntPtr.Zero ? Native.GetAncestor(ptWin, 2) : IntPtr.Zero;
                    string ptTitle = ptRoot != IntPtr.Zero ? GetWindowTitle(ptRoot) : "";
                    string ptProc = "";
                    if (ptRoot != IntPtr.Zero)
                    {
                        Native.GetWindowThreadProcessId(ptRoot, out uint ptPid);
                        try { ptProc = Process.GetProcessById((int)ptPid).ProcessName; } catch { }
                    }

                    if ((int)fgPid != SelfPid && !IsWindowBlackout(winTitle, proc) && !IsWindowBlackout(ptTitle, ptProc))
                    {
                        lock (_recordLock)
                        {
                            if (_recording)
                            {
                                if (fg != _recordLastHwnd && !string.IsNullOrWhiteSpace(winTitle))
                                {
                                    _recordLastHwnd = fg;
                                    _recordedSteps.Add(new ActionStep
                                    {
                                        Op = "focus_window",
                                        TitleContains = winTitle.Length > 40 ? winTitle[..40] : winTitle
                                    });
                                }
                                _recordedSteps.Add(new ActionStep { Op = "click", X = clickPt.X, Y = clickPt.Y, Button = "left" });
                            }
                        }
                    }
                }
                _prevLeftDown = leftDown;
            }
            catch { }
            Thread.Sleep(10);
        }
    }

    private static void ShowHudBanner(string text, string color, int ttlMs)
    {
        _overlay?.SetItems(new[]
        {
            new OverlayItem { Kind = "banner", Text = text, Color = color, ExpiresAtMs = Environment.TickCount64 + ttlMs }
        }, append: false);
    }

    private static bool IsLocalOrigin(string? origin)
    {
        if (string.IsNullOrEmpty(origin)) return true;
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri)) return false;
        return uri.Scheme == Uri.UriSchemeHttp &&
               (uri.Host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
                uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase));
    }

    private static async Task HandleRequestAsync(HttpListenerContext ctx, CancellationTokenSource cts)
    {
        var req = ctx.Request;
        var res = ctx.Response;
        res.ContentType = "application/json";
        string? origin = req.Headers["Origin"];
        if (!string.IsNullOrEmpty(origin) && IsLocalOrigin(origin))
            res.Headers.Add("Access-Control-Allow-Origin", origin);

        try
        {
            if (!IsLocalOrigin(origin))
            {
                await WriteJsonAsync(res, 403, new { ok = false, error = "Cross-origin requests from non-localhost origins are forbidden." });
                return;
            }

            string? expectedToken = Environment.GetEnvironmentVariable("MAXVEL_DAEMON_TOKEN");
            if (!string.IsNullOrEmpty(expectedToken) && req.HttpMethod != "OPTIONS" && req.Headers["X-MaxVel-Token"] != expectedToken)
            {
                await WriteJsonAsync(res, 401, new { ok = false, error = "Invalid or missing X-MaxVel-Token." });
                return;
            }

            string path = (req.Url?.AbsolutePath ?? "/").TrimEnd('/').ToLowerInvariant();
            if (string.IsNullOrEmpty(path)) path = "/";

            if (req.HttpMethod == "OPTIONS")
            {
                res.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                res.Headers.Add("Access-Control-Allow-Headers", "Content-Type, X-MaxVel-Token");
                res.StatusCode = 204;
                res.Close();
                return;
            }

            if (req.HttpMethod == "POST" && (path == "/act" || path == "/act_one" || path == "/overlay" || path == "/privacy" || path == "/clipboard" || path == "/windows" || path == "/find_and_click" || path == "/wait_for" || path == "/voice/start" || path == "/voice/stop" || path == "/voice/speak" || path == "/voice/stop_speaking" || path == "/voice/inject" || path == "/voice/hud" || path == "/voice/test_transcribe" || path == "/launch_any" || path == "/type_into"))
            {
                string ct = req.ContentType ?? "";
                if (!ct.Contains("application/json", StringComparison.OrdinalIgnoreCase))
                {
                    await WriteJsonAsync(res, 415, new { ok = false, error = "Content-Type must be application/json." });
                    return;
                }
            }

            if (req.HttpMethod == "GET" && path == "/health")
            {
                var bounds = Screen.PrimaryScreen?.Bounds ?? new Rectangle(0, 0, 1920, 1080);
                double ramMb = Math.Round(Process.GetCurrentProcess().WorkingSet64 / (1024.0 * 1024.0), 2);
                await WriteJsonAsync(res, 200, new
                {
                    ok = true, pid = SelfPid, ram_mb = ramMb,
                    screen_w = bounds.Width, screen_h = bounds.Height,
                    armed = _armed, @override = _overrideTriggered, override_reason = _overrideReason,
                    uptime_ms = Environment.TickCount64 - StartTick
                });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/metrics")
            {
                double ramMb = Math.Round(Process.GetCurrentProcess().WorkingSet64 / (1024.0 * 1024.0), 2);
                long pc = Interlocked.Read(ref _perceiveCount);
                long pt = Interlocked.Read(ref _perceiveTotalMs);
                await WriteJsonAsync(res, 200, new
                {
                    ok = true, pid = SelfPid, ram_mb = ramMb,
                    uptime_ms = Environment.TickCount64 - StartTick,
                    perceive_count = pc,
                    avg_perceive_ms = pc > 0 ? Math.Round((double)pt / pc, 1) : 0,
                    ocr_count = Interlocked.Read(ref _ocrCount),
                    capture_count = Interlocked.Read(ref _captureCount),
                    actions_executed = Interlocked.Read(ref _actionsExecuted),
                    armed = _armed, @override = _overrideTriggered
                });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/status")
            {
                IntPtr fg = Native.GetForegroundWindow();
                string title = GetWindowTitle(fg);
                Native.GetWindowThreadProcessId(fg, out uint pid);
                string procName = "";
                try { procName = Process.GetProcessById((int)pid).ProcessName; } catch { }
                int cachedCount;
                lock (_cacheLock) cachedCount = _cachedElements.Count;

                await WriteJsonAsync(res, 200, new
                {
                    ok = true,
                    active_window = new { hwnd = fg.ToInt64(), title, pid, process = procName },
                    cached_elements = cachedCount,
                    armed = _armed, @override = _overrideTriggered, override_reason = _overrideReason,
                    last_frame_hash = _lastFrameHash
                });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/arm")
            {
                if (Native.GetCursorPos(out var pt)) { _lastAgentX = pt.X; _lastAgentY = pt.Y; }
                _lastAgentMoveTick = Environment.TickCount64;
                _overrideTriggered = false;
                _overrideReason = "";
                _armed = true;
                await WriteJsonAsync(res, 200, new { ok = true, armed = true });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/disarm")
            {
                _armed = false;
                await WriteJsonAsync(res, 200, new { ok = true, armed = false });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/stop")
            {
                _overrideTriggered = true;
                _overrideReason = "ui_emergency_stop";
                _armed = false;
                lock (_recordLock) { _recording = false; }
                _voice.StopSpeaking();
                ShowHudBanner("MAXIMUM VELOCITY STOPPED", "red", 2200);
                await WriteJsonAsync(res, 200, new { ok = true, stopped = true, armed = false });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/reset_override")
            {
                _overrideTriggered = false;
                _overrideReason = "";
                if (Native.GetCursorPos(out var pt)) { _lastAgentX = pt.X; _lastAgentY = pt.Y; }
                await WriteJsonAsync(res, 200, new { ok = true, @override = false });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/perceive")
            {
                bool diff = ParseBool(req.QueryString["diff"], true);
                bool ocrFallback = ParseBool(req.QueryString["ocr_fallback"], true);
                int maxElements = ParseInt(req.QueryString["max_elements"], 90, 5, 250);
                int budgetMs = ParseInt(req.QueryString["budget_ms"], 150, 20, 800);
                var payload = await RunOnMtaThreadAsync(() => PerceiveForeground(diff, ocrFallback, maxElements, budgetMs));
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "GET" && path == "/ocr")
            {
                bool fullScreen = ParseBool(req.QueryString["full_screen"], false);
                var payload = RunWinRtOcr(fullScreen);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "GET" && path == "/read_text")
            {
                var payload = await RunOnMtaThreadAsync(ReadActiveWindowText);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "GET" && path == "/capture")
            {
                int maxWidth = ParseInt(req.QueryString["max_width"], 768, 256, 1920);
                int quality = ParseInt(req.QueryString["quality"], 65, 25, 95);
                bool som = ParseBool(req.QueryString["som"], true);
                bool fullScreen = ParseBool(req.QueryString["full_screen"], false);
                var payload = CaptureRoi(maxWidth, quality, som, fullScreen);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/act")
            {
                string body = await ReadBodyAsync(req);
                var actReq = JsonSerializer.Deserialize<ActRequest>(body, JsonOpts) ?? new ActRequest();
                var payload = ExecuteBatch(actReq);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/act_one")
            {
                string body = await ReadBodyAsync(req);
                var single = JsonSerializer.Deserialize<ActOneRequest>(body, JsonOpts);
                var step = single?.Action ?? JsonSerializer.Deserialize<ActionStep>(body, JsonOpts);
                var actReq = new ActRequest
                {
                    Actions = step != null ? new List<ActionStep> { step } : new List<ActionStep>(),
                    AllowHighRisk = single?.AllowHighRisk ?? false,
                    ShowOverlay = single?.ShowOverlay ?? true
                };
                var payload = ExecuteBatch(actReq);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/overlay")
            {
                string body = await ReadBodyAsync(req);
                var ovReq = JsonSerializer.Deserialize<OverlayRequest>(body, JsonOpts) ?? new OverlayRequest();
                int ttl = Math.Clamp(ovReq.TtlMs <= 0 ? 3500 : ovReq.TtlMs, 200, 60000);
                long exp = Environment.TickCount64 + ttl;
                var items = (ovReq.Items ?? new List<OverlayItem>()).Select(it => { it.ExpiresAtMs = exp; return it; }).ToList();
                _overlay?.SetItems(items, ovReq.Append);
                await WriteJsonAsync(res, 200, new { ok = true, count = items.Count, ttl_ms = ttl });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/overlay/clear")
            {
                _overlay?.ClearItems();
                await WriteJsonAsync(res, 200, new { ok = true });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/privacy")
            {
                List<string> snapshot;
                lock (_privacyLock) snapshot = new List<string>(_privacyPatterns);
                await WriteJsonAsync(res, 200, new { ok = true, patterns = snapshot });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/privacy")
            {
                string body = await ReadBodyAsync(req);
                var pReq = JsonSerializer.Deserialize<PrivacyRequest>(body, JsonOpts) ?? new PrivacyRequest();
                var clean = (pReq.Patterns ?? new List<string>())
                    .Select(s => (s ?? "").Trim().ToLowerInvariant())
                    .Where(s => !string.IsNullOrEmpty(s))
                    .Distinct()
                    .ToList();
                lock (_privacyLock) _privacyPatterns = clean;
                await WriteJsonAsync(res, 200, new { ok = true, patterns = clean });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/clipboard")
            {
                string clip = await RunOnStaThreadAsync(() =>
                {
                    for (int attempt = 0; attempt < 3; attempt++)
                    {
                        try { return Clipboard.ContainsText() ? Clipboard.GetText() : ""; }
                        catch (ExternalException) { Thread.Sleep(35); }
                    }
                    return Clipboard.ContainsText() ? Clipboard.GetText() : "";
                });
                await WriteJsonAsync(res, 200, new { ok = true, text = clip, length = clip.Length });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/clipboard")
            {
                string body = await ReadBodyAsync(req);
                var cReq = JsonSerializer.Deserialize<ClipboardRequest>(body, JsonOpts) ?? new ClipboardRequest();
                string txt = cReq.Text ?? "";
                await RunOnStaThreadAsync(() =>
                {
                    for (int attempt = 0; attempt < 3; attempt++)
                    {
                        try
                        {
                            if (string.IsNullOrEmpty(txt)) Clipboard.Clear();
                            else Clipboard.SetText(txt);
                            return true;
                        }
                        catch (ExternalException) { Thread.Sleep(35); }
                    }
                    if (string.IsNullOrEmpty(txt)) Clipboard.Clear();
                    else Clipboard.SetText(txt);
                    return true;
                });
                await WriteJsonAsync(res, 200, new { ok = true, length = txt.Length });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/windows")
            {
                await WriteJsonAsync(res, 200, new { ok = true, windows = ListVisibleWindows(30) });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/windows")
            {
                string body = await ReadBodyAsync(req);
                var wReq = JsonSerializer.Deserialize<WindowManageRequest>(body, JsonOpts) ?? new WindowManageRequest();
                var payload = ManageWindow(wReq);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/find_and_click")
            {
                string body = await ReadBodyAsync(req);
                var fReq = JsonSerializer.Deserialize<FindClickRequest>(body, JsonOpts) ?? new FindClickRequest();
                var payload = await FindAndClickAsync(fReq);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/wait_for")
            {
                string body = await ReadBodyAsync(req);
                var wReq = JsonSerializer.Deserialize<WaitForRequest>(body, JsonOpts) ?? new WaitForRequest();
                var payload = await WaitForAsync(wReq);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/record/start")
            {
                lock (_recordLock)
                {
                    _recordedSteps.Clear();
                    _recordLastHwnd = IntPtr.Zero;
                    _recording = true;
                }
                ShowHudBanner("RECORDING CLICKS (SHOW ME ONCE)...", "amber", 4000);
                await WriteJsonAsync(res, 200, new { ok = true, recording = true });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/record/stop")
            {
                List<ActionStep> steps;
                lock (_recordLock)
                {
                    _recording = false;
                    steps = new List<ActionStep>(_recordedSteps);
                    _recordedSteps.Clear();
                }
                _overlay?.ClearItems();
                await WriteJsonAsync(res, 200, new { ok = true, recording = false, count = steps.Count, steps });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/voice/status")
            {
                await WriteJsonAsync(res, 200, _voice.GetStatus());
                return;
            }

            if (req.HttpMethod == "POST" && path == "/voice/start")
            {
                string body = await ReadBodyAsync(req);
                var vReq = string.IsNullOrWhiteSpace(body) ? new VoiceStartRequest() : (JsonSerializer.Deserialize<VoiceStartRequest>(body, JsonOpts) ?? new VoiceStartRequest());
                var payload = _voice.StartListening(vReq);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/voice/stop")
            {
                await WriteJsonAsync(res, 200, _voice.StopListening());
                return;
            }

            if (req.HttpMethod == "POST" && path == "/voice/speak")
            {
                string body = await ReadBodyAsync(req);
                var sReq = JsonSerializer.Deserialize<VoiceSpeakRequest>(body, JsonOpts) ?? new VoiceSpeakRequest();
                var payload = _voice.Speak(sReq.Text ?? "", sReq.Interrupt, sReq.Voice, sReq.Rate);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/voice/stop_speaking")
            {
                _voice.StopSpeaking();
                await WriteJsonAsync(res, 200, new { ok = true, speaking = false });
                return;
            }

            if (req.HttpMethod == "GET" && path == "/voice/events")
            {
                long since = long.TryParse(req.QueryString["since"], out long s) ? s : 0;
                int timeoutMs = ParseInt(req.QueryString["timeout_ms"], 2500, 100, 15000);
                var payload = await _voice.WaitForEventsAsync(since, timeoutMs);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/voice/inject")
            {
                string body = await ReadBodyAsync(req);
                var iReq = JsonSerializer.Deserialize<VoiceInjectRequest>(body, JsonOpts) ?? new VoiceInjectRequest();
                await WriteJsonAsync(res, 200, _voice.InjectUtterance(iReq.Text ?? "", iReq.Confidence));
                return;
            }

            if (req.HttpMethod == "POST" && path == "/voice/hud")
            {
                string body = await ReadBodyAsync(req);
                var hReq = JsonSerializer.Deserialize<VoiceHudRequest>(body, JsonOpts) ?? new VoiceHudRequest();
                _voiceHud?.UpdateHud(hReq.State ?? "", hReq.Text ?? "", hReq.Visible);
                await WriteJsonAsync(res, 200, new { ok = true });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/voice/test_transcribe")
            {
                string body = await ReadBodyAsync(req);
                var tReq = JsonSerializer.Deserialize<VoiceTestTranscribeRequest>(body, JsonOpts) ?? new VoiceTestTranscribeRequest();
                var payload = await _voice.TestTranscribeAsync(tReq.Text ?? "");
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "GET" && path == "/apps")
            {
                string q = (req.QueryString["q"] ?? "").Trim();
                bool refresh = ParseBool(req.QueryString["refresh"], false);
                var all = AppIndex.GetAll(refresh);
                var items = string.IsNullOrEmpty(q)
                    ? all
                    : all.Select(a => (a, sc: AppIndex.ScoreMatch(q, a.Name)))
                         .Where(x => x.sc > 0)
                         .OrderByDescending(x => x.sc)
                         .Take(20)
                         .Select(x => x.a)
                         .ToList();
                await WriteJsonAsync(res, 200, new { ok = true, count = all.Count, apps = items });
                return;
            }

            if (req.HttpMethod == "POST" && path == "/launch_any")
            {
                string body = await ReadBodyAsync(req);
                var lReq = JsonSerializer.Deserialize<LaunchAnyRequest>(body, JsonOpts) ?? new LaunchAnyRequest();
                var payload = LaunchAnyApp(lReq.Query);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/type_into")
            {
                string body = await ReadBodyAsync(req);
                var tReq = JsonSerializer.Deserialize<TypeIntoRequest>(body, JsonOpts) ?? new TypeIntoRequest();
                var payload = await TypeIntoAsync(tReq);
                await WriteJsonAsync(res, 200, payload);
                return;
            }

            if (req.HttpMethod == "POST" && path == "/shutdown")
            {
                await WriteJsonAsync(res, 200, new { ok = true, shutting_down = true });
                cts.Cancel();
                _ = Task.Run(() => { Thread.Sleep(40); try { _listener?.Stop(); } catch { } });
                return;
            }

            await WriteJsonAsync(res, 404, new { ok = false, error = $"Unknown endpoint: {req.HttpMethod} {path}" });
        }
        catch (Exception ex)
        {
            try { await WriteJsonAsync(res, 500, new { ok = false, error = ex.Message }); } catch { }
        }
    }

    private static Task<T> RunOnMtaThreadAsync<T>(Func<T> func)
    {
        var tcs = new TaskCompletionSource<T>();
        var t = new Thread(() =>
        {
            try { tcs.SetResult(func()); }
            catch (Exception ex) { tcs.SetException(ex); }
        }) { IsBackground = true };
        t.SetApartmentState(ApartmentState.MTA);
        t.Start();
        return tcs.Task;
    }

    private static Task<T> RunOnStaThreadAsync<T>(Func<T> func)
    {
        var tcs = new TaskCompletionSource<T>();
        var t = new Thread(() =>
        {
            try { tcs.SetResult(func()); }
            catch (Exception ex) { tcs.SetException(ex); }
        }) { IsBackground = true };
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        return tcs.Task;
    }

    private static List<string> LoadInitialPrivacyPatterns()
    {
        var defaults = new List<string>
        {
            "1password", "bitwarden", "keepass", "metamask", "phantom",
            "bank", "signal", ".env", "incognito", "inprivate", "password"
        };
        try
        {
            string cfgPath = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "config", "privacy_blackout.json"));
            if (File.Exists(cfgPath))
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(cfgPath));
                if (doc.RootElement.TryGetProperty("blackout_windows", out var arr) && arr.ValueKind == JsonValueKind.Array)
                {
                    var loaded = arr.EnumerateArray()
                        .Select(x => (x.GetString() ?? "").Trim().ToLowerInvariant())
                        .Where(s => !string.IsNullOrEmpty(s))
                        .Distinct()
                        .ToList();
                    if (loaded.Count > 0) return loaded;
                }
            }
        }
        catch { }
        return defaults;
    }

    private static bool IsWindowBlackout(string title, string procName)
    {
        string t = (title ?? "").ToLowerInvariant();
        string p = (procName ?? "").ToLowerInvariant();
        List<string> patterns;
        lock (_privacyLock) patterns = new List<string>(_privacyPatterns);
        foreach (string pat in patterns)
        {
            if (string.IsNullOrEmpty(pat)) continue;
            if (t.Contains(pat, StringComparison.Ordinal) || p.Contains(pat, StringComparison.Ordinal))
                return true;
        }
        return false;
    }

    private static int ApplyPrivacyMasks(Bitmap bmp, Rectangle roi)
    {
        int masked = 0;
        var rects = new List<Rectangle>();
        Native.EnumWindows((hWnd, _) =>
        {
            if (!Native.IsWindowVisible(hWnd) || Native.IsIconic(hWnd)) return true;
            Native.GetWindowThreadProcessId(hWnd, out uint pid);
            if ((int)pid == SelfPid) return true;
            string title = GetWindowTitle(hWnd);
            string proc = "";
            try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
            if (!IsWindowBlackout(title, proc)) return true;
            if (Native.GetWindowRect(hWnd, out var wr))
            {
                var r = Rectangle.FromLTRB(wr.Left, wr.Top, wr.Right, wr.Bottom);
                r.Intersect(roi);
                if (r.Width > 8 && r.Height > 8) rects.Add(r);
            }
            return true;
        }, IntPtr.Zero);

        if (rects.Count == 0) return 0;
        using var g = Graphics.FromImage(bmp);
        using var fill = new SolidBrush(Color.FromArgb(9, 14, 25));
        using var border = new Pen(Color.FromArgb(255, 70, 85), 2f);
        using var txtBrush = new SolidBrush(Color.FromArgb(255, 166, 32));
        using var font = new Font("Consolas", 11f, FontStyle.Bold);
        foreach (var r in rects)
        {
            var local = new Rectangle(r.X - roi.X, r.Y - roi.Y, r.Width, r.Height);
            g.FillRectangle(fill, local);
            g.DrawRectangle(border, local);
            g.DrawString("PRIVACY BLACKOUT", font, txtBrush, local.X + 10, local.Y + 10);
            masked++;
        }
        return masked;
    }

    private static Rectangle GetActiveRoi(bool fullScreen)
    {
        Rectangle screenBounds = Screen.PrimaryScreen?.Bounds ?? new Rectangle(0, 0, 1920, 1080);
        if (fullScreen) return screenBounds;
        IntPtr fg = Native.GetForegroundWindow();
        if (fg != IntPtr.Zero && Native.GetWindowRect(fg, out var wr))
        {
            var candidate = Rectangle.FromLTRB(wr.Left, wr.Top, wr.Right, wr.Bottom);
            candidate.Intersect(SystemInformation.VirtualScreen);
            if (candidate.Width >= 100 && candidate.Height >= 100) return candidate;
        }
        return screenBounds;
    }

    private static (List<OcrLineItem> lines, Rectangle roi, long elapsedMs) RunOcrInternal(bool fullScreen)
    {
        var sw = Stopwatch.StartNew();
        Rectangle roi = GetActiveRoi(fullScreen);
        string tmp = Path.Combine(Path.GetTempPath(), $"maxvel_ocr_{Environment.CurrentManagedThreadId}.bmp");
        try
        {
            using (var bmp = new Bitmap(roi.Width, roi.Height, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(bmp))
                    g.CopyFromScreen(roi.Location, Point.Empty, roi.Size, CopyPixelOperation.SourceCopy);
                ApplyPrivacyMasks(bmp, roi);
                bmp.Save(tmp, ImageFormat.Bmp);
            }
            var rawLines = _ocrWorker.RecognizeFile(tmp);
            foreach (var ln in rawLines)
            {
                ln.X += roi.X;
                ln.Y += roi.Y;
            }
            Interlocked.Increment(ref _ocrCount);
            sw.Stop();
            return (rawLines, roi, sw.ElapsedMilliseconds);
        }
        finally
        {
            try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
        }
    }

    private static object RunWinRtOcr(bool fullScreen)
    {
        var (lines, roi, elapsedMs) = RunOcrInternal(fullScreen);
        var compact = string.Join("\n", lines.Take(60).Select((l, idx) =>
            $"[O{idx + 1}] \"{l.Text}\" @({l.X + l.W / 2},{l.Y + l.H / 2})"));
        return new
        {
            ok = true,
            engine = "winrt_ocr",
            elapsed_ms = elapsedMs,
            roi = new { x = roi.X, y = roi.Y, w = roi.Width, h = roi.Height },
            line_count = lines.Count,
            lines,
            compact_ocr = compact
        };
    }

    private static object ReadActiveWindowText()
    {
        var sw = Stopwatch.StartNew();
        IntPtr fg = Native.GetForegroundWindow();
        string title = GetWindowTitle(fg);
        var sb = new StringBuilder();
        if (fg != IntPtr.Zero)
        {
            Native.GetWindowThreadProcessId(fg, out uint fgPid);
            string proc = "";
            try { proc = Process.GetProcessById((int)fgPid).ProcessName; } catch { }
            if (IsWindowBlackout(title, proc))
            {
                sw.Stop();
                return new { ok = true, redacted = true, reason = "privacy_blackout", window_title = "[REDACTED]", text = "", length = 0, elapsed_ms = sw.ElapsedMilliseconds };
            }
            if ((int)fgPid != SelfPid)
            {
                try
                {
                    var root = AutomationElement.FromHandle(fg);
                    var cond = new OrCondition(
                        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document),
                        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
                    var matches = root.FindAll(TreeScope.Descendants, cond);
                    int count = 0;
                    foreach (AutomationElement el in matches)
                    {
                        if (count++ >= 12 || sw.ElapsedMilliseconds > 300) break;
                        try
                        {
                            if (el.Current.IsOffscreen || el.Current.IsPassword) continue;
                            if (el.TryGetCurrentPattern(TextPattern.Pattern, out object tpObj) && tpObj is TextPattern tp)
                            {
                                string t = tp.DocumentRange.GetText(4000) ?? "";
                                if (!string.IsNullOrEmpty(t)) sb.AppendLine(t.TrimEnd());
                            }
                            else if (el.TryGetCurrentPattern(ValuePattern.Pattern, out object vpObj) && vpObj is ValuePattern vp)
                            {
                                string v = vp.Current.Value ?? "";
                                if (!string.IsNullOrEmpty(v)) sb.AppendLine(v.TrimEnd());
                            }
                        }
                        catch { }
                    }
                }
                catch { }
            }
        }
        sw.Stop();
        string text = sb.ToString().Trim();
        return new { ok = true, window_title = title, text, length = text.Length, elapsed_ms = sw.ElapsedMilliseconds };
    }

    private static object PerceiveForeground(bool diff, bool ocrFallback, int maxElements, int budgetMs)
    {
        var sw = Stopwatch.StartNew();
        IntPtr fg = Native.GetForegroundWindow();
        string title = GetWindowTitle(fg);
        Native.GetWindowThreadProcessId(fg, out uint fgPid);
        string procName = "";
        try { procName = Process.GetProcessById((int)fgPid).ProcessName; } catch { }

        Rectangle winRect = GetActiveRoi(false);
        if (IsWindowBlackout(title, procName))
        {
            lock (_cacheLock)
            {
                _cachedElements = new Dictionary<int, UiElementInfo>();
                _cachedAutoElements = new Dictionary<int, AutomationElement>();
            }
            sw.Stop();
            return new
            {
                ok = true,
                redacted = true,
                reason = "privacy_blackout",
                perception_tier = 0,
                elapsed_ms = sw.ElapsedMilliseconds,
                budget_hit = false,
                active_window = new { hwnd = fg.ToInt64(), title = "[PRIVACY BLACKOUT]", pid = fgPid, process = procName, x = winRect.X, y = winRect.Y, w = winRect.Width, h = winRect.Height },
                element_count = 0,
                tree_hash = "BLACKOUT",
                unchanged = false,
                diff_summary = new { added = 0, changed = 0, removed = 0 },
                compact_tree = "[PRIVACY BLACKOUT ACTIVE — CONTENT REDACTED ON-DEVICE]",
                compact_delta = "[PRIVACY BLACKOUT ACTIVE — CONTENT REDACTED ON-DEVICE]",
                approx_tokens = 10,
                elements = Array.Empty<UiElementInfo>(),
                open_windows = ListVisibleWindows(15)
            };
        }

        var elements = new List<UiElementInfo>();
        var autoMap = new Dictionary<int, AutomationElement>();
        int perceptionTier = 0;

        if (fg != IntPtr.Zero && (int)fgPid != SelfPid)
        {
            try
            {
                var root = AutomationElement.FromHandle(fg);
                var walker = TreeWalker.ControlViewWalker;
                var queue = new Queue<(AutomationElement el, int depth)>();
                queue.Enqueue((root, 0));

                int nextId = 1;
                while (queue.Count > 0 && elements.Count < maxElements && sw.ElapsedMilliseconds < budgetMs)
                {
                    var (curr, depth) = queue.Dequeue();
                    if (depth > 18) continue;

                    try
                    {
                        var curInfo = curr.Current;
                        if (!curInfo.IsOffscreen)
                        {
                            var ct = curInfo.ControlType;
                            var rect = curInfo.BoundingRectangle;
                            if (MeaningfulControlTypes.Contains(ct) && !rect.IsEmpty && rect.Width >= 4 && rect.Height >= 4)
                            {
                                string name = (curInfo.Name ?? "").Trim();
                                string val = "";
                                if (ct == ControlType.Edit || ct == ControlType.ComboBox || ct == ControlType.Document)
                                {
                                    if (curInfo.IsPassword)
                                    {
                                        val = "[REDACTED]";
                                    }
                                    else
                                    {
                                        if (curr.TryGetCurrentPattern(ValuePattern.Pattern, out object pat) && pat is ValuePattern vp)
                                        {
                                            try { val = (vp.Current.Value ?? "").Trim(); } catch { }
                                        }
                                        if (string.IsNullOrEmpty(val) && curr.TryGetCurrentPattern(TextPattern.Pattern, out object tpObj) && tpObj is TextPattern tp)
                                        {
                                            try { val = (tp.DocumentRange.GetText(120) ?? "").Trim(); } catch { }
                                        }
                                    }
                                }

                                bool keep = ct != ControlType.Text || !string.IsNullOrEmpty(name);
                                if (keep && (!string.IsNullOrEmpty(name) || !string.IsNullOrEmpty(val) || ct == ControlType.Edit || ct == ControlType.Document))
                                {
                                    int x = (int)Math.Round(rect.Left);
                                    int y = (int)Math.Round(rect.Top);
                                    int w = (int)Math.Round(rect.Width);
                                    int h = (int)Math.Round(rect.Height);
                                    int id = nextId++;
                                    autoMap[id] = curr;
                                    elements.Add(new UiElementInfo
                                    {
                                        Id = id,
                                        Type = ct.ProgrammaticName.Replace("ControlType.", ""),
                                        Name = name,
                                        Value = val,
                                        X = x, Y = y, W = w, H = h,
                                        Cx = x + w / 2, Cy = y + h / 2,
                                        Enabled = curInfo.IsEnabled,
                                        Focused = curInfo.HasKeyboardFocus
                                    });
                                }
                            }
                        }

                        var child = walker.GetFirstChild(curr);
                        int childGuard = 0;
                        while (child != null && childGuard++ < 160 && sw.ElapsedMilliseconds < budgetMs)
                        {
                            queue.Enqueue((child, depth + 1));
                            child = walker.GetNextSibling(child);
                        }
                    }
                    catch { }
                }
            }
            catch { }
        }

        // Tier 1 fallback: Native Windows WinRT OCR when UIA yields <3 elements (e.g. Electron / Canvas / PDF)
        if (ocrFallback && elements.Count < 3)
        {
            try
            {
                var (ocrLines, _, _) = RunOcrInternal(false);
                if (ocrLines.Count > 0)
                {
                    perceptionTier = 1;
                    int nextId = elements.Count + 1;
                    foreach (var ln in ocrLines.Take(maxElements - elements.Count))
                    {
                        elements.Add(new UiElementInfo
                        {
                            Id = nextId++,
                            Type = "OcrText",
                            Name = ln.Text,
                            Value = "",
                            X = ln.X, Y = ln.Y, W = ln.W, H = ln.H,
                            Cx = ln.X + ln.W / 2, Cy = ln.Y + ln.H / 2,
                            Enabled = true,
                            Focused = false
                        });
                    }
                }
            }
            catch { }
        }

        string treeText = string.Join("\n", elements.Select(e => e.CompactLine()));
        string treeHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{fg.ToInt64()}|{treeText}")))[..16];

        var newDict = elements.ToDictionary(e => e.Id);
        var currentByKey = new Dictionary<string, UiElementInfo>();
        foreach (var e in elements)
            currentByKey[$"{e.Type}|{e.Name}|{e.Cx / 16},{e.Cy / 16}"] = e;

        bool unchanged = false;
        string compactDelta = "";
        int addedCount = 0, removedCount = 0, changedCount = 0;

        lock (_cacheLock)
        {
            _cachedElements = newDict;
            _cachedAutoElements = autoMap;
            if (diff && _prevHwnd == fg && !string.IsNullOrEmpty(_prevTreeHash))
            {
                if (_prevTreeHash == treeHash)
                {
                    unchanged = true;
                    compactDelta = "[UNCHANGED]";
                }
                else
                {
                    var deltaLines = new List<string>();
                    foreach (var kv in currentByKey)
                    {
                        if (!_prevBySigKey.TryGetValue(kv.Key, out var oldEl))
                        {
                            addedCount++;
                            deltaLines.Add("+ " + kv.Value.CompactLine());
                        }
                        else if (oldEl.Value != kv.Value.Value || oldEl.Focused != kv.Value.Focused || oldEl.Enabled != kv.Value.Enabled)
                        {
                            changedCount++;
                            deltaLines.Add("~ " + kv.Value.CompactLine());
                        }
                    }
                    foreach (var kv in _prevBySigKey)
                    {
                        if (!currentByKey.ContainsKey(kv.Key))
                        {
                            removedCount++;
                            deltaLines.Add($"- {kv.Value.Type} \"{kv.Value.Name}\"");
                        }
                    }
                    compactDelta = deltaLines.Count > 0 ? string.Join("\n", deltaLines.Take(40)) : treeText;
                }
            }
            _prevHwnd = fg;
            _prevBySigKey = currentByKey;
            _prevTreeHash = treeHash;
        }

        var openWindows = ListVisibleWindows(15);
        sw.Stop();
        Interlocked.Increment(ref _perceiveCount);
        Interlocked.Add(ref _perceiveTotalMs, sw.ElapsedMilliseconds);

        string activeText = string.IsNullOrEmpty(compactDelta) ? treeText : compactDelta;
        return new
        {
            ok = true,
            perception_tier = perceptionTier,
            elapsed_ms = sw.ElapsedMilliseconds,
            budget_hit = sw.ElapsedMilliseconds >= budgetMs,
            active_window = new
            {
                hwnd = fg.ToInt64(), title, pid = fgPid, process = procName,
                x = winRect.X, y = winRect.Y, w = winRect.Width, h = winRect.Height
            },
            element_count = elements.Count,
            tree_hash = treeHash,
            unchanged,
            diff_summary = new { added = addedCount, changed = changedCount, removed = removedCount },
            compact_tree = treeText,
            compact_delta = activeText,
            approx_tokens = Math.Max(1, activeText.Length / 4),
            elements,
            open_windows = openWindows
        };
    }

    private static object CaptureRoi(int maxWidth, int quality, bool som, bool fullScreen)
    {
        var sw = Stopwatch.StartNew();
        Rectangle roi = GetActiveRoi(fullScreen);

        using var rawBmp = new Bitmap(roi.Width, roi.Height, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(rawBmp))
            g.CopyFromScreen(roi.Location, Point.Empty, roi.Size, CopyPixelOperation.SourceCopy);
        int maskedWindows = ApplyPrivacyMasks(rawBmp, roi);

        int outW = Math.Min(maxWidth, roi.Width);
        double scale = (double)outW / roi.Width;
        int outH = Math.Max(1, (int)Math.Round(roi.Height * scale));

        using var resized = new Bitmap(outW, outH, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(resized))
        {
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.DrawImage(rawBmp, 0, 0, outW, outH);

            if (som)
            {
                List<UiElementInfo> els;
                lock (_cacheLock) els = _cachedElements.Values.ToList();
                using var pen = new Pen(Color.FromArgb(0, 235, 255), 1.5f);
                using var badgeBg = new SolidBrush(Color.FromArgb(20, 25, 40));
                using var badgeFg = new SolidBrush(Color.FromArgb(0, 245, 255));
                using var font = new Font("Consolas", 8f, FontStyle.Bold);

                foreach (var el in els.Take(60))
                {
                    int rx = (int)Math.Round((el.X - roi.X) * scale);
                    int ry = (int)Math.Round((el.Y - roi.Y) * scale);
                    int rw = Math.Max(6, (int)Math.Round(el.W * scale));
                    int rh = Math.Max(6, (int)Math.Round(el.H * scale));
                    if (rx < 0 || ry < 0 || rx >= outW || ry >= outH) continue;

                    g.DrawRectangle(pen, rx, ry, Math.Min(rw, outW - rx - 1), Math.Min(rh, outH - ry - 1));
                    string tag = el.Id.ToString();
                    var tsz = g.MeasureString(tag, font);
                    int bx = Math.Max(0, rx);
                    int by = Math.Max(0, ry - (int)tsz.Height);
                    g.FillRectangle(badgeBg, bx, by, (int)tsz.Width + 4, (int)tsz.Height);
                    g.DrawString(tag, font, badgeFg, bx + 2, by);
                }
            }
        }

        byte[] luma = Compute16x16Luma(resized);
        double deltaPct = 100.0;
        string frameHash;
        lock (_lumaLock)
        {
            if (_prevLuma != null && _prevLuma.Length == luma.Length)
            {
                int diffSum = 0;
                for (int i = 0; i < luma.Length; i++) diffSum += Math.Abs(luma[i] - _prevLuma[i]);
                deltaPct = Math.Round((diffSum / (255.0 * luma.Length)) * 100.0, 2);
            }
            _prevLuma = luma;
            frameHash = Convert.ToHexString(SHA256.HashData(luma))[..12];
            _lastFrameHash = frameHash;
        }

        using var ms = new MemoryStream();
        var jpgEncoder = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
        using var encParams = new EncoderParameters(1);
        encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
        resized.Save(ms, jpgEncoder, encParams);
        byte[] bytes = ms.ToArray();
        Interlocked.Increment(ref _captureCount);
        sw.Stop();

        return new
        {
            ok = true, elapsed_ms = sw.ElapsedMilliseconds,
            width = outW, height = outH, origin_x = roi.X, origin_y = roi.Y,
            scale_x = Math.Round(1.0 / scale, 4), scale_y = Math.Round(1.0 / scale, 4),
            bytes = bytes.Length, pixel_delta_pct = deltaPct, frame_hash = frameHash, som, masked_windows = maskedWindows,
            base64_jpeg = Convert.ToBase64String(bytes)
        };
    }

    private static byte[] Compute16x16Luma(Bitmap bmp)
    {
        using var tiny = new Bitmap(16, 16, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(tiny))
        {
            g.InterpolationMode = InterpolationMode.Bilinear;
            g.DrawImage(bmp, 0, 0, 16, 16);
        }
        byte[] outBytes = new byte[256];
        for (int y = 0; y < 16; y++)
            for (int x = 0; x < 16; x++)
            {
                var p = tiny.GetPixel(x, y);
                outBytes[y * 16 + x] = (byte)((p.R * 30 + p.G * 59 + p.B * 11) / 100);
            }
        return outBytes;
    }

    private static object ExecuteBatch(ActRequest req)
    {
        var sw = Stopwatch.StartNew();
        var actions = req.Actions ?? new List<ActionStep>();
        if (actions.Count == 0) return new { ok = true, completed_steps = 0, elapsed_ms = 0 };

        if (!req.AllowHighRisk)
        {
            for (int i = 0; i < actions.Count; i++)
            {
                var step = actions[i];
                string op = (step.Op ?? "").ToLowerInvariant();
                if ((op == "type" || op == "set_value") && !string.IsNullOrEmpty(step.Text) && DestructiveCmdRegex.IsMatch(step.Text))
                {
                    ShowHudBanner($"SAFETY BLOCKED: {step.Text}", "red", 3000);
                    return new { ok = false, blocked = true, step_index = i, reason = $"Destructive command pattern blocked: {step.Text}" };
                }
                if (op == "launch_app")
                {
                    string appName = Path.GetFileName((step.App ?? "").Trim());
                    if (BlockedApps.Contains(appName) || DestructiveCmdRegex.IsMatch($"{step.App} {step.Args}"))
                    {
                        ShowHudBanner($"SAFETY BLOCKED: {step.App}", "red", 3000);
                        return new { ok = false, blocked = true, step_index = i, reason = $"High-risk launch blocked: {step.App}" };
                    }
                }
                if (op == "hotkey" && step.Keys != null)
                {
                    var norm = step.Keys.Select(k => k.Trim().ToLowerInvariant()).OrderBy(k => k).ToArray();
                    if (norm.SequenceEqual(new[] { "alt", "ctrl", "delete" }) || norm.SequenceEqual(new[] { "alt", "control", "del" }))
                    {
                        ShowHudBanner("SAFETY BLOCKED: Protected OS hotkey", "red", 3000);
                        return new { ok = false, blocked = true, step_index = i, reason = "Protected OS hotkey blocked: ctrl+alt+delete" };
                    }
                }
                if (op == "click" || op == "move" || op == "invoke" || op == "smart_click" || op == "set_value")
                {
                    UiElementInfo? flagged = null;
                    lock (_cacheLock)
                    {
                        if (step.Id.HasValue)
                        {
                            if (_cachedElements.TryGetValue(step.Id.Value, out var el) && DestructiveUiRegex.IsMatch(el.Name))
                                flagged = el;
                        }
                        else if (step.X.HasValue && step.Y.HasValue)
                        {
                            flagged = _cachedElements.Values.FirstOrDefault(e =>
                                step.X.Value >= e.X && step.X.Value <= e.X + e.W &&
                                step.Y.Value >= e.Y && step.Y.Value <= e.Y + e.H &&
                                DestructiveUiRegex.IsMatch(e.Name));
                        }
                    }
                    if (flagged != null)
                    {
                        ShowHudBanner($"SAFETY PAUSED: Confirm '{flagged.Name}'", "orange", 3500);
                        return new { ok = false, blocked = true, step_index = i, reason = $"High-impact UI control requires allow_high_risk=true: [{flagged.Id}] {flagged.Name}" };
                    }
                }
            }
        }

        bool autoArmed = false;
        if (!_armed && !_overrideTriggered)
        {
            if (Native.GetCursorPos(out var pt)) { _lastAgentX = pt.X; _lastAgentY = pt.Y; }
            _lastAgentMoveTick = Environment.TickCount64;
            _armed = true;
            autoArmed = true;
        }

        int completed = 0;
        var log = new List<string>();
        int? lastSpawnedPid = null;

        try
        {
            for (int i = 0; i < actions.Count; i++)
        {
            if (_overrideTriggered)
                return new { ok = false, aborted = true, reason = _overrideReason, completed_steps = completed, log, elapsed_ms = sw.ElapsedMilliseconds };

            var step = actions[i];
            string op = (step.Op ?? "").ToLowerInvariant();

            if (op == "invoke" || op == "smart_click")
            {
                string method = "win32_click";
                bool invoked = false;
                AutomationElement? ael = null;
                UiElementInfo? uel = null;
                if (step.Id.HasValue)
                {
                    lock (_cacheLock)
                    {
                        _cachedAutoElements.TryGetValue(step.Id.Value, out ael);
                        _cachedElements.TryGetValue(step.Id.Value, out uel);
                    }
                }
                if (req.ShowOverlay && uel != null)
                {
                    _overlay?.SetItems(new[]
                    {
                        new OverlayItem { Kind = "reticle", X = uel.Cx, Y = uel.Cy, Text = $"INVOKE #{uel.Id}", Color = "cyan", ExpiresAtMs = Environment.TickCount64 + 1200 }
                    }, append: false);
                }
                if (ael != null && (step.Button == null || step.Button.Equals("left", StringComparison.OrdinalIgnoreCase)))
                {
                    try
                    {
                        if (ael.TryGetCurrentPattern(InvokePattern.Pattern, out object ipObj) && ipObj is InvokePattern ip)
                        {
                            ip.Invoke();
                            invoked = true;
                            method = "uia_invoke";
                        }
                        else if (ael.TryGetCurrentPattern(TogglePattern.Pattern, out object tpObj) && tpObj is TogglePattern tp)
                        {
                            tp.Toggle();
                            invoked = true;
                            method = "uia_toggle";
                        }
                        else if (ael.TryGetCurrentPattern(SelectionItemPattern.Pattern, out object spObj) && spObj is SelectionItemPattern sp)
                        {
                            sp.Select();
                            invoked = true;
                            method = "uia_select";
                        }
                    }
                    catch { invoked = false; }
                }
                if (!invoked)
                {
                    if (op == "invoke" && !step.X.HasValue && uel == null)
                        return new { ok = false, error = $"Cached UI element id {step.Id} not invokable.", step_index = i, completed_steps = completed };
                    if (!ResolveTargetCoords(step, out int tx, out int ty, out string err))
                        return new { ok = false, error = err, step_index = i, completed_steps = completed };
                    MoveCursorSafe(tx, ty);
                    Thread.Sleep(12);
                    SendMouseClick(step.Button ?? "left");
                    method = "win32_click";
                }
                log.Add($"{op}({step.Id?.ToString() ?? $"{step.X},{step.Y}"})[{method}]");
            }
            else if (op == "set_value")
            {
                string txt = step.Text ?? "";
                bool setOk = false;
                AutomationElement? ael = null;
                if (step.Id.HasValue)
                {
                    lock (_cacheLock) _cachedAutoElements.TryGetValue(step.Id.Value, out ael);
                }
                if (ael != null)
                {
                    try
                    {
                        if (ael.TryGetCurrentPattern(ValuePattern.Pattern, out object vpObj) && vpObj is ValuePattern vp && !vp.Current.IsReadOnly)
                        {
                            vp.SetValue(txt);
                            setOk = true;
                        }
                    }
                    catch { setOk = false; }
                }
                if (!setOk)
                {
                    if (step.Id.HasValue || step.X.HasValue || step.Y.HasValue)
                    {
                        if (!ResolveTargetCoords(step, out int tx, out int ty, out string err))
                            return new { ok = false, error = err, step_index = i, completed_steps = completed };
                        MoveCursorSafe(tx, ty);
                        Thread.Sleep(12);
                        SendMouseClick("left");
                        Thread.Sleep(25);
                    }
                    SendUnicodeString(txt);
                }
                log.Add($"set_value({txt.Length} chars,direct={setOk})");
            }
            else if (op == "click" || op == "move")
            {
                if (!ResolveTargetCoords(step, out int tx, out int ty, out string err))
                    return new { ok = false, error = err, step_index = i, completed_steps = completed };

                if (req.ShowOverlay)
                {
                    _overlay?.SetItems(new[]
                    {
                        new OverlayItem
                        {
                            Kind = "reticle", X = tx, Y = ty,
                            Text = op == "click" ? $"CLICK #{step.Id?.ToString() ?? $"{tx},{ty}"}" : "MOVE",
                            Color = "lime", ExpiresAtMs = Environment.TickCount64 + 1200
                        }
                    }, append: false);
                }

                MoveCursorSafe(tx, ty);
                if (op == "click") { Thread.Sleep(12); SendMouseClick(step.Button ?? "left"); }
                log.Add($"{op}({tx},{ty})");
            }
            else if (op == "type")
            {
                string txt = step.Text ?? "";
                SendUnicodeString(txt);
                log.Add($"type({txt.Length} chars)");
            }
            else if (op == "hotkey")
            {
                var keys = step.Keys ?? new List<string>();
                if (!SendHotkey(keys))
                    return new { ok = false, error = $"No recognized keys in hotkey: [{string.Join(",", keys)}]", step_index = i, completed_steps = completed };
                log.Add($"hotkey({string.Join("+", keys)})");
            }
            else if (op == "scroll")
            {
                if (step.X.HasValue && step.Y.HasValue) MoveCursorSafe(step.X.Value, step.Y.Value);
                SendMouseWheel(step.Delta ?? -240);
                log.Add($"scroll({step.Delta ?? -240})");
            }
            else if (op == "focus_window")
            {
                string needle = step.TitleContains ?? "";
                bool focused = FocusWindowByTitle(needle);
                log.Add($"focus_window({needle})={focused}");
            }
            else if (op == "launch_app")
            {
                string app = (step.App ?? "").Trim();
                if (string.IsNullOrEmpty(app))
                    return new { ok = false, error = "launch_app requires app", step_index = i, completed_steps = completed };
                try
                {
                    var psi = new ProcessStartInfo { FileName = app, Arguments = step.Args ?? "", UseShellExecute = true };
                    using var p = Process.Start(psi);
                    if (p != null) lastSpawnedPid = p.Id;
                    log.Add($"launch_app({app})");
                }
                catch (Exception ex)
                {
                    return new { ok = false, error = $"launch_app failed: {ex.Message}", step_index = i, completed_steps = completed };
                }
            }
            else if (op == "wait")
            {
                int ms = Math.Clamp(step.Ms ?? 200, 10, 5000);
                Thread.Sleep(ms);
                log.Add($"wait({ms}ms)");
            }
            else if (op == "wait_for")
            {
                var wRes = WaitForAsync(new WaitForRequest
                {
                    WindowContains = step.TitleContains,
                    TextContains = step.Text,
                    TimeoutMs = step.Ms ?? 6000,
                    PollMs = 150
                }).GetAwaiter().GetResult();
                var wJson = JsonSerializer.SerializeToElement(wRes, JsonOpts);
                bool matched = wJson.TryGetProperty("matched", out var mp) && mp.GetBoolean();
                if (!matched)
                    return new { ok = false, error = $"wait_for timed out ({step.TitleContains} / {step.Text})", step_index = i, completed_steps = completed };
                log.Add($"wait_for({step.TitleContains}/{step.Text})");
            }
            else
            {
                return new { ok = false, error = $"Unknown op '{op}'", step_index = i, completed_steps = completed };
            }

            completed++;
            Interlocked.Increment(ref _actionsExecuted);
            if (i + 1 < actions.Count) Thread.Sleep(15);
            }
        }
        finally
        {
            if (autoArmed) _armed = false;
        }

        sw.Stop();
        return new { ok = true, completed_steps = completed, spawned_pid = lastSpawnedPid, log, elapsed_ms = sw.ElapsedMilliseconds };
    }

    private static bool ResolveTargetCoords(ActionStep step, out int x, out int y, out string err)
    {
        if (step.Id.HasValue)
        {
            UiElementInfo? el = null;
            lock (_cacheLock) _cachedElements.TryGetValue(step.Id.Value, out el);
            if (el == null) { x = 0; y = 0; err = $"Cached UI element id {step.Id.Value} not found."; return false; }
            x = el.Cx; y = el.Cy; err = ""; return true;
        }
        if (step.X.HasValue && step.Y.HasValue) { x = step.X.Value; y = step.Y.Value; err = ""; return true; }
        x = 0; y = 0; err = "Click/move step requires either id or x+y."; return false;
    }

    private static void MoveCursorSafe(int x, int y)
    {
        _agentMoving = true;
        try
        {
            _lastAgentX = x; _lastAgentY = y;
            _lastAgentMoveTick = Environment.TickCount64;
            Native.SetCursorPos(x, y);
            if (Native.GetCursorPos(out var actual))
            {
                _lastAgentX = actual.X;
                _lastAgentY = actual.Y;
            }
            _lastAgentMoveTick = Environment.TickCount64;
        }
        finally { _agentMoving = false; }
    }

    private static void SendMouseClick(string button)
    {
        string b = button.ToLowerInvariant();
        Native.INPUT[] inputs = b switch
        {
            "right" => new[] { MouseFlagInput(Native.MOUSEEVENTF_RIGHTDOWN), MouseFlagInput(Native.MOUSEEVENTF_RIGHTUP) },
            "double" => new[] { MouseFlagInput(Native.MOUSEEVENTF_LEFTDOWN), MouseFlagInput(Native.MOUSEEVENTF_LEFTUP), MouseFlagInput(Native.MOUSEEVENTF_LEFTDOWN), MouseFlagInput(Native.MOUSEEVENTF_LEFTUP) },
            _ => new[] { MouseFlagInput(Native.MOUSEEVENTF_LEFTDOWN), MouseFlagInput(Native.MOUSEEVENTF_LEFTUP) }
        };
        Native.SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<Native.INPUT>());
    }

    private static void SendMouseWheel(int delta)
    {
        var input = new Native.INPUT
        {
            type = Native.INPUT_MOUSE,
            u = new Native.InputUnion { mi = new Native.MOUSEINPUT { dwFlags = Native.MOUSEEVENTF_WHEEL, mouseData = unchecked((uint)delta) } }
        };
        Native.SendInput(1, new[] { input }, Marshal.SizeOf<Native.INPUT>());
    }

    private static Native.INPUT MouseFlagInput(uint flags) => new()
    {
        type = Native.INPUT_MOUSE,
        u = new Native.InputUnion { mi = new Native.MOUSEINPUT { dwFlags = flags } }
    };

    private static void SendUnicodeString(string text)
    {
        if (string.IsNullOrEmpty(text)) return;
        foreach (char ch in text)
        {
            if (ch == '\r') continue;
            Native.INPUT[] pair;
            if (ch == '\n')
            {
                pair = new[] { KeyVkInput(0x0D, false), KeyVkInput(0x0D, true) };
            }
            else
            {
                pair = new[]
                {
                    new Native.INPUT { type = Native.INPUT_KEYBOARD, u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wVk = 0, wScan = ch, dwFlags = Native.KEYEVENTF_UNICODE } } },
                    new Native.INPUT { type = Native.INPUT_KEYBOARD, u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wVk = 0, wScan = ch, dwFlags = Native.KEYEVENTF_UNICODE | Native.KEYEVENTF_KEYUP } } }
                };
            }
            Native.SendInput(2, pair, Marshal.SizeOf<Native.INPUT>());
            Thread.Sleep(2);
        }
    }

    private static bool SendHotkey(List<string> keys)
    {
        var vks = keys.Select(MapVirtualKey).Where(k => k != 0).ToList();
        if (vks.Count == 0) return false;
        var inputs = new List<Native.INPUT>(vks.Count * 2);
        foreach (ushort vk in vks) inputs.Add(KeyVkInput(vk, false));
        for (int i = vks.Count - 1; i >= 0; i--) inputs.Add(KeyVkInput(vks[i], true));
        Native.SendInput((uint)inputs.Count, inputs.ToArray(), Marshal.SizeOf<Native.INPUT>());
        return true;
    }

    private static Native.INPUT KeyVkInput(ushort vk, bool keyUp) => new()
    {
        type = Native.INPUT_KEYBOARD,
        u = new Native.InputUnion { ki = new Native.KEYBDINPUT { wVk = vk, dwFlags = keyUp ? Native.KEYEVENTF_KEYUP : 0 } }
    };

    private static ushort MapVirtualKey(string key)
    {
        string k = (key ?? "").Trim().ToLowerInvariant();
        if (k.Length == 1)
        {
            char c = k[0];
            if (c >= 'a' && c <= 'z') return (ushort)('A' + (c - 'a'));
            if (c >= '0' && c <= '9') return (ushort)c;
        }
        return k switch
        {
            "ctrl" or "control" => 0x11, "alt" => 0x12, "shift" => 0x10, "win" or "lwin" or "super" => 0x5B,
            "enter" or "return" => 0x0D, "tab" => 0x09, "esc" or "escape" => 0x1B, "backspace" or "back" => 0x08,
            "delete" or "del" => 0x2E, "space" => 0x20, "up" => 0x26, "down" => 0x28, "left" => 0x25, "right" => 0x27,
            "home" => 0x24, "end" => 0x23, "pgup" or "pageup" => 0x21, "pgdn" or "pagedown" => 0x22,
            "+" or "plus" or "=" or "equal" => 0xBB, "-" or "minus" => 0xBD, "," or "comma" => 0xBC, "." or "period" => 0xBE,
            "/" or "slash" => 0xBF, ";" or "semicolon" => 0xBA, "'" or "quote" => 0xDE, "[" or "lbracket" => 0xDB,
            "]" or "rbracket" => 0xDD, "\\" or "backslash" => 0xDC, "`" or "tilde" => 0xC0,
            "f1" => 0x70, "f2" => 0x71, "f3" => 0x72, "f4" => 0x73, "f5" => 0x74, "f6" => 0x75,
            "f7" => 0x76, "f8" => 0x77, "f9" => 0x78, "f10" => 0x79, "f11" => 0x7A, "f12" => 0x7B,
            "volume_mute" or "mute" => 0xAD, "volume_down" => 0xAE, "volume_up" => 0xAF,
            "media_next" => 0xB0, "media_prev" => 0xB1, "media_stop" => 0xB2, "media_play_pause" => 0xB3,
            "printscreen" or "prtsc" => 0x2C,
            _ => 0
        };
    }

    private static object ManageWindow(WindowManageRequest req)
    {
        string action = (req.Action ?? "focus").Trim().ToLowerInvariant();
        string needle = (req.TitleContains ?? "").Trim();
        if (action == "list")
            return new { ok = true, windows = ListVisibleWindows(30) };

        IntPtr match = IntPtr.Zero;
        if (!string.IsNullOrEmpty(needle))
        {
            Native.EnumWindows((hWnd, _) =>
            {
                if (!Native.IsWindowVisible(hWnd)) return true;
                string t = GetWindowTitle(hWnd);
                if (!string.IsNullOrEmpty(t) && t.Contains(needle, StringComparison.OrdinalIgnoreCase)) { match = hWnd; return false; }
                return true;
            }, IntPtr.Zero);
        }
        else
        {
            match = Native.GetForegroundWindow();
        }
        if (match == IntPtr.Zero) return new { ok = false, error = $"Window not found: '{needle}'" };

        string matchedTitle = GetWindowTitle(match);
        Native.GetWindowThreadProcessId(match, out uint matchPid);
        string matchProc = "";
        try { matchProc = Process.GetProcessById((int)matchPid).ProcessName; } catch { }
        if (IsWindowBlackout(matchedTitle, matchProc))
            return new { ok = false, redacted = true, error = "Window is protected by Privacy Blackout." };

        var area = Screen.FromHandle(match).WorkingArea;
        bool ok = true;
        switch (action)
        {
            case "focus":
                if (Native.IsIconic(match)) Native.ShowWindow(match, Native.SW_RESTORE);
                ok = FocusWindowHandle(match);
                break;
            case "minimize":
                ok = Native.ShowWindow(match, Native.SW_MINIMIZE);
                break;
            case "maximize":
                ok = Native.ShowWindow(match, Native.SW_MAXIMIZE);
                break;
            case "restore":
                ok = Native.ShowWindow(match, Native.SW_RESTORE);
                break;
            case "snap_left":
                Native.ShowWindow(match, Native.SW_RESTORE);
                ok = Native.MoveWindow(match, area.Left, area.Top, area.Width / 2, area.Height, true);
                FocusWindowHandle(match);
                break;
            case "snap_right":
                Native.ShowWindow(match, Native.SW_RESTORE);
                ok = Native.MoveWindow(match, area.Left + area.Width / 2, area.Top, area.Width / 2, area.Height, true);
                FocusWindowHandle(match);
                break;
            case "close":
                ok = Native.PostMessage(match, Native.WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
                break;
            default:
                return new { ok = false, error = $"Unknown window action: '{action}'" };
        }
        return new { ok, action, title = matchedTitle };
    }

    private static bool IsForegroundBlackout()
    {
        IntPtr fg = Native.GetForegroundWindow();
        if (fg == IntPtr.Zero) return false;
        string title = GetWindowTitle(fg);
        Native.GetWindowThreadProcessId(fg, out uint pid);
        string proc = "";
        try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
        return IsWindowBlackout(title, proc);
    }

    private static object LaunchAnyApp(string query)
    {
        string q = (query ?? "").Trim();
        if (string.IsNullOrEmpty(q)) return new { ok = false, error = "query is required" };
        if (BlockedApps.Contains(q) || DestructiveCmdRegex.IsMatch(q))
            return new { ok = false, blocked = true, error = $"App '{q}' blocked by safety policy." };

        var (best, score) = AppIndex.FindBest(q);
        if (best == null)
            return new { ok = false, matched = false, error = $"No installed app matching '{q}' found." };

        try
        {
            var psi = new ProcessStartInfo { FileName = best.Target, Arguments = best.Args, UseShellExecute = true };
            using var p = Process.Start(psi);
            return new { ok = true, matched = true, app = best.Name, kind = best.Kind, score, spawned_pid = p?.Id };
        }
        catch (Exception ex)
        {
            return new { ok = false, matched = true, app = best.Name, error = ex.Message };
        }
    }

    private static (UiElementInfo? el, int score, string source, int scanned) FindBestTargetOnScreen(string query, bool ocrFallback, bool forceOcrFallback)
    {
        List<UiElementInfo> snapshot;
        lock (_cacheLock) snapshot = _cachedElements.Values.ToList();

        UiElementInfo? best = null;
        int bestScore = 0;
        foreach (var e in snapshot)
        {
            int sc = Math.Max(AppIndex.ScoreMatch(query, e.Name), AppIndex.ScoreMatch(query, e.Value));
            if (sc > bestScore) { bestScore = sc; best = e; }
        }
        if (best != null && bestScore >= 50)
            return (best, bestScore, "uia", snapshot.Count);

        if ((ocrFallback || forceOcrFallback) && !IsForegroundBlackout())
        {
            var (lines, _, _) = RunOcrInternal(false);
            OcrLineItem? bestOcr = null;
            int ocrScore = 0;
            foreach (var ln in lines)
            {
                int sc = AppIndex.ScoreMatch(query, ln.Text);
                if (sc > ocrScore) { ocrScore = sc; bestOcr = ln; }
            }
            if (bestOcr != null && ocrScore >= 50)
            {
                var synthetic = new UiElementInfo
                {
                    Id = -1,
                    Type = "OcrText",
                    Name = bestOcr.Text,
                    X = bestOcr.X,
                    Y = bestOcr.Y,
                    W = bestOcr.W,
                    H = bestOcr.H,
                    Cx = bestOcr.X + bestOcr.W / 2,
                    Cy = bestOcr.Y + bestOcr.H / 2,
                    Enabled = true
                };
                return (synthetic, ocrScore, "ocr", snapshot.Count + lines.Count);
            }
            return (null, 0, "none", snapshot.Count + lines.Count);
        }

        return (null, 0, "none", snapshot.Count);
    }

    private static async Task<object> FindAndClickAsync(FindClickRequest req)
    {
        string q = (req.Query ?? "").Trim();
        if (string.IsNullOrEmpty(q)) return new { ok = false, error = "query is required" };

        await RunOnMtaThreadAsync(() => PerceiveForeground(false, req.OcrFallback, 90, 150));
        var (best, score, src, scanned) = FindBestTargetOnScreen(q, req.OcrFallback, forceOcrFallback: req.OcrFallback);

        if (best == null)
            return new { ok = false, matched = false, error = $"No UI element or OCR text matching '{q}' found.", scanned };

        string op = req.Hover ? "move" : (best.Id > 0 && req.InvokeFirst && !req.DoubleClick && (req.Button == null || req.Button == "left") ? "smart_click" : "click");
        string btn = req.DoubleClick ? "double" : (req.Button ?? "left");
        var step = best.Id > 0
            ? new ActionStep { Op = op, Id = best.Id, Button = btn }
            : new ActionStep { Op = op == "smart_click" ? "click" : op, X = best.Cx, Y = best.Cy, Button = btn };

        var actRes = ExecuteBatch(new ActRequest
        {
            AllowHighRisk = req.AllowHighRisk,
            ShowOverlay = true,
            Actions = new List<ActionStep> { step }
        });
        var actJson = JsonSerializer.SerializeToElement(actRes, JsonOpts);
        bool actOk = actJson.TryGetProperty("ok", out var okProp) && okProp.GetBoolean();
        bool blocked = actJson.TryGetProperty("blocked", out var blkProp) && blkProp.GetBoolean();
        bool aborted = actJson.TryGetProperty("aborted", out var abProp) && abProp.GetBoolean();
        return new { ok = actOk, matched = true, source = src, score, blocked, aborted, target = best, result = actRes };
    }

    private static async Task<object> TypeIntoAsync(TypeIntoRequest req)
    {
        string q = (req.Query ?? "").Trim();
        string txt = req.Text ?? "";
        if (string.IsNullOrEmpty(q)) return new { ok = false, error = "query is required" };

        if (!req.AllowHighRisk && DestructiveCmdRegex.IsMatch(txt))
            return new { ok = false, blocked = true, error = "Destructive text blocked by daemon guard." };

        await RunOnMtaThreadAsync(() => PerceiveForeground(false, true, 90, 150));
        var (best, score, src, scanned) = FindBestTargetOnScreen(q, true, forceOcrFallback: true);
        if (best == null)
            return new { ok = false, matched = false, error = $"No input target matching '{q}' found.", scanned };

        var steps = new List<ActionStep>();
        if (best.Id > 0)
            steps.Add(new ActionStep { Op = "set_value", Id = best.Id, Text = txt });
        else
        {
            steps.Add(new ActionStep { Op = "click", X = best.Cx, Y = best.Cy, Button = "left" });
            steps.Add(new ActionStep { Op = "wait", Ms = 60 });
            steps.Add(new ActionStep { Op = "type", Text = txt });
        }
        if (req.Submit)
            steps.Add(new ActionStep { Op = "hotkey", Keys = new List<string> { "enter" } });

        var actRes = ExecuteBatch(new ActRequest
        {
            AllowHighRisk = req.AllowHighRisk,
            ShowOverlay = true,
            Actions = steps
        });
        var actJson = JsonSerializer.SerializeToElement(actRes, JsonOpts);
        bool actOk = actJson.TryGetProperty("ok", out var okProp) && okProp.GetBoolean();
        return new { ok = actOk, matched = true, source = src, score, target = best, result = actRes };
    }

    private static async Task<object> WaitForAsync(WaitForRequest req)
    {
        var sw = Stopwatch.StartNew();
        int timeoutMs = Math.Clamp(req.TimeoutMs <= 0 ? 6000 : req.TimeoutMs, 200, 30000);
        int pollMs = Math.Clamp(req.PollMs <= 0 ? 250 : req.PollMs, 100, 2000);
        string winNeedle = (req.WindowContains ?? "").Trim();
        string txtNeedle = (req.TextContains ?? "").Trim();
        if (string.IsNullOrEmpty(winNeedle) && string.IsNullOrEmpty(txtNeedle))
            return new { ok = false, matched = false, error = "window_contains or text_contains is required." };

        while (sw.ElapsedMilliseconds < timeoutMs)
        {
            IntPtr fg = Native.GetForegroundWindow();
            string fgTitle = GetWindowTitle(fg);
            Native.GetWindowThreadProcessId(fg, out uint fgPid);
            string fgProc = "";
            try { fgProc = Process.GetProcessById((int)fgPid).ProcessName; } catch { }
            bool isBlackout = IsWindowBlackout(fgTitle, fgProc);
            string safeTitle = isBlackout ? "[PRIVACY BLACKOUT]" : fgTitle;

            bool winOk = string.IsNullOrEmpty(winNeedle) || (!isBlackout && fgTitle.Contains(winNeedle, StringComparison.OrdinalIgnoreCase));

            if (winOk && string.IsNullOrEmpty(txtNeedle))
            {
                return new { ok = true, matched = true, elapsed_ms = sw.ElapsedMilliseconds, window = safeTitle };
            }

            if (winOk && !string.IsNullOrEmpty(txtNeedle) && !isBlackout)
            {
                await RunOnMtaThreadAsync(() => PerceiveForeground(false, true, 90, 150));
                UiElementInfo? el;
                lock (_cacheLock)
                {
                    el = _cachedElements.Values.FirstOrDefault(e =>
                        e.Name.Contains(txtNeedle, StringComparison.OrdinalIgnoreCase) ||
                        e.Value.Contains(txtNeedle, StringComparison.OrdinalIgnoreCase));
                }
                if (el != null)
                {
                    return new { ok = true, matched = true, elapsed_ms = sw.ElapsedMilliseconds, window = safeTitle, match = el };
                }
            }
            await Task.Delay(pollMs);
        }

        return new { ok = false, matched = false, elapsed_ms = sw.ElapsedMilliseconds, error = "Timed out waiting for condition." };
    }

    private static bool FocusWindowHandle(IntPtr match)
    {
        if (Native.IsIconic(match)) Native.ShowWindow(match, Native.SW_RESTORE);
        IntPtr fg = Native.GetForegroundWindow();
        uint fgThread = fg != IntPtr.Zero ? Native.GetWindowThreadProcessId(fg, out _) : 0;
        uint curThread = Native.GetCurrentThreadId();
        bool attached = false;
        try
        {
            if (fgThread != 0 && fgThread != curThread)
                attached = Native.AttachThreadInput(curThread, fgThread, true);
            Native.BringWindowToTop(match);
            return Native.SetForegroundWindow(match);
        }
        finally
        {
            if (attached) Native.AttachThreadInput(curThread, fgThread, false);
        }
    }

    private static bool FocusWindowByTitle(string needle)
    {
        if (string.IsNullOrWhiteSpace(needle)) return false;
        IntPtr match = IntPtr.Zero;
        Native.EnumWindows((hWnd, _) =>
        {
            if (!Native.IsWindowVisible(hWnd)) return true;
            string t = GetWindowTitle(hWnd);
            if (!string.IsNullOrEmpty(t) && t.Contains(needle, StringComparison.OrdinalIgnoreCase)) { match = hWnd; return false; }
            return true;
        }, IntPtr.Zero);
        if (match == IntPtr.Zero) return false;
        return FocusWindowHandle(match);
    }

    private static List<string> ListVisibleWindows(int maxCount)
    {
        var list = new List<string>();
        Native.EnumWindows((hWnd, _) =>
        {
            if (list.Count >= maxCount) return false;
            if (!Native.IsWindowVisible(hWnd)) return true;
            Native.GetWindowThreadProcessId(hWnd, out uint pid);
            if ((int)pid == SelfPid) return true;
            string t = GetWindowTitle(hWnd);
            string proc = "";
            try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
            if (IsWindowBlackout(t, proc)) { list.Add("[PRIVACY BLACKOUT]"); return true; }
            if (!string.IsNullOrWhiteSpace(t) && t != "Program Manager") list.Add(t.Length > 70 ? t[..67] + "..." : t);
            return true;
        }, IntPtr.Zero);
        return list;
    }

    private static string GetWindowTitle(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero) return "";
        int len = Native.GetWindowTextLength(hWnd);
        if (len <= 0) return "";
        var sb = new StringBuilder(len + 1);
        Native.GetWindowText(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    private static bool ParseBool(string? raw, bool def) =>
        string.IsNullOrWhiteSpace(raw) ? def : raw.Equals("true", StringComparison.OrdinalIgnoreCase) || raw == "1";

    private static int ParseInt(string? raw, int def, int min, int max) =>
        int.TryParse(raw, out int v) ? Math.Clamp(v, min, max) : def;

    private static async Task<string> ReadBodyAsync(HttpListenerRequest req, int maxBytes = 262144)
    {
        using var ms = new MemoryStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int read;
        while ((read = await req.InputStream.ReadAsync(buf, 0, buf.Length)) > 0)
        {
            total += read;
            if (total > maxBytes) throw new InvalidOperationException("Request body exceeds 256 KB limit.");
            ms.Write(buf, 0, read);
        }
        return (req.ContentEncoding ?? Encoding.UTF8).GetString(ms.ToArray());
    }

    private static async Task WriteJsonAsync(HttpListenerResponse res, int statusCode, object payload)
    {
        res.StatusCode = statusCode;
        byte[] bytes = JsonSerializer.SerializeToUtf8Bytes(payload, JsonOpts);
        res.ContentLength64 = bytes.Length;
        await res.OutputStream.WriteAsync(bytes);
        res.Close();
    }
}
