# Runs once as SYSTEM at the golden image's first logon. Leaves the VM powered
# off, which is how the host knows the image is ready.
Start-Transcript -Path C:\smoke-finish-transcript.log

# Account setup logs in as a temporary defaultuser0 first, which fires this too.
$deadline = (Get-Date).AddMinutes(30)
while (-not (Get-Process explorer -IncludeUserName -ErrorAction SilentlyContinue |
    Where-Object UserName -like '*\smoke')) {
  if ((Get-Date) -gt $deadline) { throw 'smoke never logged on' }
  Start-Sleep 5
}

# The app instances run in this logged-on desktop session, not in SSH's. The
# answer file's auto-logon only lasts one logon.
$winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
Set-ItemProperty $winlogon AutoAdminLogon '1'
Set-ItemProperty $winlogon DefaultUserName 'smoke'
Set-ItemProperty $winlogon DefaultPassword 'smoke'
Remove-ItemProperty $winlogon AutoLogonCount -ErrorAction SilentlyContinue

Unregister-ScheduledTask smoke-finish -Confirm:$false
Stop-Transcript
Stop-Computer -Force
