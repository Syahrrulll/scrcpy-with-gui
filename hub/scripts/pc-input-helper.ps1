# Persistent Win32 SendInput / DPI-Aware Cursor & Keyboard Helper for ScrcpyHub PC -> HP Stream
# Reads one JSON command per line from stdin for <2ms latency input injection.

Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;

public class PcInputNative {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    public const uint MOUSEEVENTF_LEFTDOWN   = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP     = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN  = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP    = 0x0010;
    public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    public const uint MOUSEEVENTF_MIDDLEUP   = 0x0040;
    public const uint MOUSEEVENTF_WHEEL      = 0x0800;
    public const uint KEYEVENTF_KEYUP        = 0x0002;

    public static void MoveAbs(int x, int y) { SetCursorPos(x, y); }
    public static void MoveRel(int dx, int dy) {
        POINT p;
        if (GetCursorPos(out p)) SetCursorPos(p.X + dx, p.Y + dy);
    }
    public static void Click(string btn) {
        if (btn == "right") {
            mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, UIntPtr.Zero);
        } else if (btn == "middle") {
            mouse_event(MOUSEEVENTF_MIDDLEDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_MIDDLEUP, 0, 0, 0, UIntPtr.Zero);
        } else {
            mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
        }
    }
    public static void MouseDown(string btn) {
        mouse_event(btn == "right" ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
    }
    public static void MouseUp(string btn) {
        mouse_event(btn == "right" ? MOUSEEVENTF_RIGHTUP : MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
    }
    public static void Wheel(int delta) {
        mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, UIntPtr.Zero);
    }
    public static void KeyDown(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); }
    public static void KeyUp(byte vk)   { keybd_event(vk, 0, KEYEVENTF_KEYUP, UIntPtr.Zero); }
    public static void KeyTap(byte vk)  { KeyDown(vk); KeyUp(vk); }
}
"@

[PcInputNative]::SetProcessDPIAware() | Out-Null
$screenW = [PcInputNative]::GetSystemMetrics(0)
$screenH = [PcInputNative]::GetSystemMetrics(1)
$virtX   = [PcInputNative]::GetSystemMetrics(76)
$virtY   = [PcInputNative]::GetSystemMetrics(77)
$virtW   = [PcInputNative]::GetSystemMetrics(78)
$virtH   = [PcInputNative]::GetSystemMetrics(79)
if ($virtW -le 0) { $virtW = $screenW; $virtH = $screenH; $virtX = 0; $virtY = 0 }

$vkMap = @{
    "esc"=0x1B; "escape"=0x1B; "enter"=0x0D; "tab"=0x09; "space"=0x20; "backspace"=0x08; "delete"=0x2E;
    "up"=0x26; "down"=0x28; "left"=0x25; "right"=0x27;
    "ctrl"=0x11; "alt"=0x12; "shift"=0x10; "win"=0x5B;
    "w"=0x57; "a"=0x41; "s"=0x53; "d"=0x44; "e"=0x45; "f"=0x46; "r"=0x52; "q"=0x51; "c"=0x43; "v"=0x56;
    "f11"=0x7A; "volup"=0xAF; "voldown"=0xAE; "mute"=0xAD; "playpause"=0xB3
}

[Console]::Out.WriteLine("INPUT_HELPER_READY:${screenW}x${screenH}")
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
        $cmd = $line | ConvertFrom-Json
        $bx = if ($null -ne $cmd.bx) { [int]$cmd.bx } else { 0 }
        $by = if ($null -ne $cmd.by) { [int]$cmd.by } else { 0 }
        $bw = if ($null -ne $cmd.bw -and [int]$cmd.bw -gt 0) { [int]$cmd.bw } else { $screenW }
        $bh = if ($null -ne $cmd.bh -and [int]$cmd.bh -gt 0) { [int]$cmd.bh } else { $screenH }

        switch ($cmd.type) {
            "move" {
                $nx = [Math]::Max(0.0, [Math]::Min(1.0, [double]$cmd.nx))
                $ny = [Math]::Max(0.0, [Math]::Min(1.0, [double]$cmd.ny))
                [PcInputNative]::MoveAbs($bx + [int]([Math]::Round($nx * $bw)), $by + [int]([Math]::Round($ny * $bh)))
            }
            "rel" {
                [PcInputNative]::MoveRel([int]$cmd.dx, [int]$cmd.dy)
            }
            "click" {
                if ($null -ne $cmd.nx -and $null -ne $cmd.ny) {
                    $nx = [Math]::Max(0.0, [Math]::Min(1.0, [double]$cmd.nx))
                    $ny = [Math]::Max(0.0, [Math]::Min(1.0, [double]$cmd.ny))
                    [PcInputNative]::MoveAbs($bx + [int]([Math]::Round($nx * $bw)), $by + [int]([Math]::Round($ny * $bh)))
                }
                [PcInputNative]::Click([string]($cmd.button))
            }
            "down" {
                if ($null -ne $cmd.nx -and $null -ne $cmd.ny) {
                    $nx = [Math]::Max(0.0, [Math]::Min(1.0, [double]$cmd.nx))
                    $ny = [Math]::Max(0.0, [Math]::Min(1.0, [double]$cmd.ny))
                    [PcInputNative]::MoveAbs($bx + [int]([Math]::Round($nx * $bw)), $by + [int]([Math]::Round($ny * $bh)))
                }
                [PcInputNative]::MouseDown([string]($cmd.button))
            }
            "up" {
                [PcInputNative]::MouseUp([string]($cmd.button))
            }
            "wheel" {
                [PcInputNative]::Wheel([int]$cmd.delta)
            }
            "key" {
                $k = ([string]$cmd.key).ToLower()
                $vk = if ($vkMap.ContainsKey($k)) { $vkMap[$k] } elseif ($null -ne $cmd.vk) { [byte]$cmd.vk } else { 0 }
                if ($vk -gt 0) {
                    if ($cmd.action -eq "down") { [PcInputNative]::KeyDown([byte]$vk) }
                    elseif ($cmd.action -eq "up") { [PcInputNative]::KeyUp([byte]$vk) }
                    else { [PcInputNative]::KeyTap([byte]$vk) }
                }
            }
            "combo" {
                $vks = @()
                foreach ($k in $cmd.keys) {
                    $lk = ([string]$k).ToLower()
                    if ($vkMap.ContainsKey($lk)) { $vks += [byte]$vkMap[$lk] }
                }
                foreach ($v in $vks) { [PcInputNative]::KeyDown($v) }
                for ($i = $vks.Count - 1; $i -ge 0; $i--) { [PcInputNative]::KeyUp($vks[$i]) }
            }
            "text" {
                if (-not [string]::IsNullOrEmpty($cmd.value)) {
                    $safe = ([string]$cmd.value) -replace '([+^%~(){}\[\]])', '{$1}'
                    [System.Windows.Forms.SendKeys]::SendWait($safe)
                }
            }
        }
    } catch {
        # Ignore malformed packets to keep helper alive
    }
}
