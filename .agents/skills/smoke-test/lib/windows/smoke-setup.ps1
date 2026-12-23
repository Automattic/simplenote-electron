# Runs once as SYSTEM, from SetupComplete.cmd. Windows creates the account
# only after this, so the rest happens in smoke-finish.ps1 at its first logon.
param([string]$Media)

$ErrorActionPreference = 'Stop'
Start-Transcript -Path C:\smoke-setup-transcript.log

# Unless their publisher is trusted, the drivers' install waits on a prompt that
# nobody sees.
Get-ChildItem "$Media\Drivers" -Recurse -Filter *.cat | Where-Object FullName -match 'w11\\ARM64' |
  ForEach-Object { (Get-AuthenticodeSignature $_.FullName).SignerCertificate } |
  Where-Object { $_ } | Sort-Object Thumbprint -Unique | ForEach-Object {
    $store = New-Object Security.Cryptography.X509Certificates.X509Store TrustedPublisher, LocalMachine
    $store.Open('ReadWrite'); $store.Add($_); $store.Close()
  }

# Drivers (NetKVM included) and the QEMU guest agent that `utmctl exec` and
# `utmctl ip-address` talk to.
$tools = Get-ChildItem "$Media\utm-guest-tools-*.exe" | Select-Object -First 1
Start-Process $tools.FullName -ArgumentList '/S' -Wait

$deadline = (Get-Date).AddMinutes(5)
while (-not (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.PrefixOrigin -eq 'Dhcp' })) {
  if ((Get-Date) -gt $deadline) { throw 'No DHCP address after installing the guest tools' }
  Start-Sleep 5
}

$msi = Get-ChildItem "$Media\OpenSSH-ARM64-*.msi" | Select-Object -First 1
Start-Process msiexec.exe -ArgumentList '/i', "`"$($msi.FullName)`"", '/qn', '/norestart' -Wait
$sshd = 'C:\ProgramData\ssh\sshd_config'
while (-not (Test-Path $sshd)) { Start-Service sshd; Start-Sleep 2 }
Set-Service sshd -StartupType Automatic
# Above the stock config's trailing Match block, or it only applies to admins.
Set-Content $sshd (@('PasswordAuthentication no') + (Get-Content $sshd))
New-ItemProperty HKLM:\SOFTWARE\OpenSSH -Name DefaultShell -PropertyType String -Force `
  -Value C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe | Out-Null
if (-not (Get-NetFirewallRule -Name smoke-sshd -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -Name smoke-sshd -DisplayName 'OpenSSH (smoke test)' `
    -Direction Inbound -Protocol TCP -LocalPort 22 -Action Allow | Out-Null
}

# Each run writes its own key here through the guest agent. sshd ignores the
# file unless only Administrators and SYSTEM can write it.
$keys = 'C:\ProgramData\ssh\administrators_authorized_keys'
New-Item -ItemType File -Force $keys | Out-Null
icacls $keys /inheritance:r /grant 'Administrators:F' /grant 'SYSTEM:F' | Out-Null

powercfg /hibernate off
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
New-Item -Force 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization' |
  New-ItemProperty -Name NoLockScreen -Value 1 -PropertyType DWord -Force | Out-Null
New-Item -Force 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' |
  New-ItemProperty -Name NoAutoUpdate -Value 1 -PropertyType DWord -Force | Out-Null

New-Item -ItemType Directory -Force C:\smoke | Out-Null
Copy-Item "$Media\smoke-finish.ps1" C:\smoke\
$action = New-ScheduledTaskAction powershell.exe '-NoProfile -ExecutionPolicy Bypass -File C:\smoke\smoke-finish.ps1'
Register-ScheduledTask smoke-finish -Action $action -Trigger (New-ScheduledTaskTrigger -AtLogOn) `
  -Principal (New-ScheduledTaskPrincipal -UserId SYSTEM -RunLevel Highest) | Out-Null
Stop-Transcript
