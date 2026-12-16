$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$csharp = @"
using System;
using System.Runtime.InteropServices;

public class RemoteDeskWin32 {
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    public const uint MOUSEEVENTF_WHEEL = 0x0800;
    public const uint KEYEVENTF_KEYUP = 0x0002;

    public static void SendKeyCombo(byte[] vks) {
        foreach (byte vk in vks) keybd_event(vk, 0, 0, UIntPtr.Zero);
        for (int i = vks.Length - 1; i >= 0; i--) keybd_event(vks[i], 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Windows.Forms,System.Drawing

function Get-MonitorsList {
    $list = @()
    $idx = 0
    foreach ($scr in [System.Windows.Forms.Screen]::AllScreens) {
        $list += @{
            index = $idx
            name = $scr.DeviceName
            primary = $scr.Primary
            x = $scr.Bounds.X
            y = $scr.Bounds.Y
            width = $scr.Bounds.Width
            height = $scr.Bounds.Height
        }
        $idx++
    }
    return $list
}

$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }

$readyObj = @{ type = "ready"; monitors = (Get-MonitorsList) } | ConvertTo-Json -Compress -Depth 4
[Console]::Out.WriteLine($readyObj)
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    try {
        $req = $line | ConvertFrom-Json
        if ($req.cmd -eq "capture") {
            $screens = [System.Windows.Forms.Screen]::AllScreens
            $idx = [int]$req.monitorIndex
            if ($idx -lt 0 -or $idx -ge $screens.Length) { $idx = 0 }
            $bounds = $screens[$idx].Bounds
            $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
            $g = [System.Drawing.Graphics]::FromImage($bmp)
            $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
            $g.Dispose()

            $ms = New-Object System.IO.MemoryStream
            $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
            $q = [long]$req.quality
            if ($q -lt 25) { $q = 25 }
            if ($q -gt 95) { $q = 95 }
            $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, $q)
            $bmp.Save($ms, $jpegCodec, $encParams)
            $bmp.Dispose()

            $b64 = [Convert]::ToBase64String($ms.ToArray())
            $ms.Dispose()

            $out = @{
                type = "frame"
                width = $bounds.Width
                height = $bounds.Height
                image = $b64
            } | ConvertTo-Json -Compress
            [Console]::Out.WriteLine($out)
            [Console]::Out.Flush()
        }
        elseif ($req.cmd -eq "input") {
            $ev = $req.event
            $screens = [System.Windows.Forms.Screen]::AllScreens
            $idx = [int]$req.monitorIndex
            if ($idx -lt 0 -or $idx -ge $screens.Length) { $idx = 0 }
            $bounds = $screens[$idx].Bounds

            if ($ev.kind -eq "mousemove" -or $ev.kind -eq "mousedown" -or $ev.kind -eq "mouseup" -or $ev.kind -eq "dblclick") {
                $absX = [int]($bounds.X + ([double]$ev.nx * $bounds.Width))
                $absY = [int]($bounds.Y + ([double]$ev.ny * $bounds.Height))
                [RemoteDeskWin32]::SetCursorPos($absX, $absY) | Out-Null

                if ($ev.kind -eq "mousedown") {
                    if ($ev.button -eq 2) { [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, [UIntPtr]::Zero) }
                    elseif ($ev.button -eq 1) { [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_MIDDLEDOWN, 0, 0, 0, [UIntPtr]::Zero) }
                    else { [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero) }
                }
                elseif ($ev.kind -eq "mouseup") {
                    if ($ev.button -eq 2) { [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_RIGHTUP, 0, 0, 0, [UIntPtr]::Zero) }
                    elseif ($ev.button -eq 1) { [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_MIDDLEUP, 0, 0, 0, [UIntPtr]::Zero) }
                    else { [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero) }
                }
                elseif ($ev.kind -eq "dblclick") {
                    [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
                    [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
                    [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
                    [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
                }
            }
            elseif ($ev.kind -eq "wheel") {
                $delta = [int](-1 * [double]$ev.deltaY)
                [RemoteDeskWin32]::mouse_event([RemoteDeskWin32]::MOUSEEVENTF_WHEEL, 0, 0, $delta, [UIntPtr]::Zero)
            }
            elseif ($ev.kind -eq "keydown" -and $ev.key) {
                $k = [string]$ev.key
                if ($k.Length -eq 1 -and -not $ev.ctrlKey -and -not $ev.altKey) {
                    $escaped = $k -replace '([+^%~(){}[\]])', '{$1}'
                    [System.Windows.Forms.SendKeys]::SendWait($escaped)
                } else {
                    $map = @{
                        "Enter" = "{ENTER}"; "Backspace" = "{BACKSPACE}"; "Tab" = "{TAB}";
                        "Escape" = "{ESC}"; "Delete" = "{DEL}"; "ArrowUp" = "{UP}";
                        "ArrowDown" = "{DOWN}"; "ArrowLeft" = "{LEFT}"; "ArrowRight" = "{RIGHT}";
                        "Home" = "{HOME}"; "End" = "{END}"; "PageUp" = "{PGUP}"; "PageDown" = "{PGDN}";
                        "F1" = "{F1}"; "F2" = "{F2}"; "F3" = "{F3}"; "F4" = "{F4}";
                        "F5" = "{F5}"; "F6" = "{F6}"; "F7" = "{F7}"; "F8" = "{F8}";
                        "F9" = "{F9}"; "F10" = "{F10}"; "F11" = "{F11}"; "F12" = "{F12}"
                    }
                    $prefix = ""
                    if ($ev.ctrlKey) { $prefix += "^" }
                    if ($ev.altKey) { $prefix += "%" }
                    if ($ev.shiftKey) { $prefix += "+" }
                    $token = if ($map.ContainsKey($k)) { $map[$k] } elseif ($k.Length -eq 1) { $k.ToLower() } else { "" }
                    if ($token -ne "") {
                        [System.Windows.Forms.SendKeys]::SendWait("$prefix$token")
                    }
                }
            }
            elseif ($ev.kind -eq "combo") {
                if ($ev.combo -eq "win") {
                    [RemoteDeskWin32]::SendKeyCombo(@(0x5B))
                } elseif ($ev.combo -eq "alt-tab") {
                    [RemoteDeskWin32]::SendKeyCombo(@(0x12, 0x09))
                } elseif ($ev.combo -eq "ctrl-shift-esc") {
                    [RemoteDeskWin32]::SendKeyCombo(@(0x11, 0x10, 0x1B))
                }
            }
        }
    } catch {
        # keep bridge loop resilient
    }
}
