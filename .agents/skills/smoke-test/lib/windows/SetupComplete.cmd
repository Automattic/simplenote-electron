@echo off
rem Windows runs this as SYSTEM once setup is complete, before the first logon.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$m = (Get-PSDrive -PSProvider FileSystem | Where-Object { Test-Path ($_.Root + 'smoke-setup.ps1') }).Root; & ($m + 'smoke-setup.ps1') $m" > C:\smoke-setup.log 2>&1
