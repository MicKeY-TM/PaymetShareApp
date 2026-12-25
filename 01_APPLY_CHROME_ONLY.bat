@echo off
setlocal EnableExtensions DisableDelayedExpansion

:: ============================================================================
:: 01_APPLY_CHROME_ONLY.bat
:: Strict Default-Deny Windows Firewall with Chrome Internet + LAN Allowlist
:: Compatible with: Windows 7, Windows 10, Windows 11
:: ============================================================================

title Windows Chrome-Only Internet Firewall - Apply Configuration

set "BACKUP_DIR=C:\ChromeOnlyFirewallBackup"
set "ORIGINAL_WFW=%BACKUP_DIR%\original_firewall_policy.wfw"
set "ORIGINAL_PROFILES=%BACKUP_DIR%\original_profiles.txt"
set "ORIGINAL_NETINFO=%BACKUP_DIR%\original_network_info.txt"

:: ----------------------------------------------------------------------------
:: 1. CHECK ADMINISTRATOR PRIVILEGES (Auto-elevate if needed)
:: ----------------------------------------------------------------------------
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [INFO] Administrator privileges are required. Requesting elevation...
    where powershell.exe >nul 2>&1
    if %errorlevel% equ 0 (
        powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
        exit /b %errorlevel%
    ) else (
        echo [ERROR] Please right-click this script and select "Run as administrator".
        pause
        exit /b 1
    )
)

cd /d "%~dp0"

:: ----------------------------------------------------------------------------
:: 2. INITIALIZE BACKUP DIRECTORY AND TIMESTAMPED LOG
:: ----------------------------------------------------------------------------
if not exist "%BACKUP_DIR%" (
    mkdir "%BACKUP_DIR%" >nul 2>&1
    if errorlevel 1 (
        echo [ERROR] Failed to create backup directory: %BACKUP_DIR%
        pause
        exit /b 1
    )
)

call :GetTimestamp TS
set "LOG_FILE=%BACKUP_DIR%\apply_%TS%.log"

call :Log "========================================================================"
call :Log "Windows Chrome-Only Internet Firewall - Apply Started (%TS%)"
call :Log "Script: %~f0"
call :Log "Backup Directory: %BACKUP_DIR%"
call :Log "NOTE: This creates a Windows Firewall policy backup, NOT a full system image."
call :Log "========================================================================"

:: ----------------------------------------------------------------------------
:: 3. DETECT OS VERSION AND POWERSHELL / NETSECURITY AVAILABILITY
:: ----------------------------------------------------------------------------
set "OS_NAME=Unknown"
set "OS_VER=Unknown"
set "OS_BUILD=Unknown"
set "HAS_PS=0"
set "PS_MAJOR=0"
set "HAS_NETSECURITY=0"
set "HAS_FWCOM=0"

for /f "tokens=2,*" %%A in ('reg query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion" /v ProductName 2^>nul ^| findstr /i "ProductName"') do set "OS_NAME=%%B"
for /f "tokens=2,*" %%A in ('reg query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion" /v CurrentVersion 2^>nul ^| findstr /i "CurrentVersion"') do set "OS_VER=%%B"
for /f "tokens=2,*" %%A in ('reg query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion" /v CurrentBuildNumber 2^>nul ^| findstr /i "CurrentBuildNumber"') do set "OS_BUILD=%%B"

where powershell.exe >nul 2>&1
if %errorlevel% equ 0 set "HAS_PS=1"

if "%HAS_PS%"=="1" (
    for /f %%V in ('powershell.exe -NoProfile -Command "$PSVersionTable.PSVersion.Major" 2^>nul') do set "PS_MAJOR=%%V"
    powershell.exe -NoProfile -Command "if (Get-Module -ListAvailable -Name NetSecurity) { exit 0 } else { exit 1 }" >nul 2>&1
    if %errorlevel% equ 0 set "HAS_NETSECURITY=1"

    powershell.exe -NoProfile -Command "try { $null = New-Object -ComObject HNetCfg.FwPolicy2; exit 0 } catch { exit 1 }" >nul 2>&1
    if %errorlevel% equ 0 set "HAS_FWCOM=1"
)

call :Log "Detected OS: %OS_NAME% (Version %OS_VER%, Build %OS_BUILD%)"
call :Log "PowerShell Available: %HAS_PS% (Major v%PS_MAJOR%)"
call :Log "NetSecurity Cmdlets Available: %HAS_NETSECURITY% (Win 10/11=1, Win 7=0)"
call :Log "HNetCfg.FwPolicy2 COM Available: %HAS_FWCOM% (Win 7/10/11=1)"

where netsh.exe >nul 2>&1
if %errorlevel% neq 0 (
    call :Log "[CRITICAL] netsh.exe not found. Cannot configure Windows Firewall."
    pause
    exit /b 1
)

:: ----------------------------------------------------------------------------
:: 4. DETECT CENTRALLY MANAGED GROUP POLICY FIREWALL SETTINGS
:: ----------------------------------------------------------------------------
call :Log "Checking for centrally managed Group Policy firewall settings..."
set "GPO_DETECTED=0"

reg query "HKLM\SOFTWARE\Policies\Microsoft\WindowsFirewall\DomainProfile" >nul 2>&1
if %errorlevel% equ 0 set "GPO_DETECTED=1"
reg query "HKLM\SOFTWARE\Policies\Microsoft\WindowsFirewall\PrivateProfile" >nul 2>&1
if %errorlevel% equ 0 set "GPO_DETECTED=1"
reg query "HKLM\SOFTWARE\Policies\Microsoft\WindowsFirewall\PublicProfile" >nul 2>&1
if %errorlevel% equ 0 set "GPO_DETECTED=1"
reg query "HKLM\SOFTWARE\Policies\Microsoft\WindowsFirewall\StandardProfile" >nul 2>&1
if %errorlevel% equ 0 set "GPO_DETECTED=1"

if "%GPO_DETECTED%"=="1" (
    call :Log "[WARNING] Centrally managed Group Policy Windows Firewall keys detected under HKLM\SOFTWARE\Policies\Microsoft\WindowsFirewall."
    call :Log "[CRITICAL] Group Policy can override local firewall rules or default actions. Safe enforcement cannot be guaranteed."
    echo.
    echo [ABORTED] Group Policy firewall settings detected. No changes were made.
    echo Check log: %LOG_FILE%
    pause
    exit /b 1
)
call :Log "No conflicting Group Policy firewall keys detected."

:: ----------------------------------------------------------------------------
:: 5. VERIFY ALL REQUIRED APPLICATION EXECUTABLE PATHS
:: ----------------------------------------------------------------------------
call :Log "Verifying required application executable paths..."

set "CHROME_EXE=C:\Program Files\Google\Chrome\Application\chrome.exe"
set "CHROME_PROXY_EXE=C:\Program Files\Google\Chrome\Application\chrome_proxy.exe"

set "VNC_SERVER=C:\Program Files\RealVNC\VNC Server\vncserver.exe"
set "VNC_SERVER_UI=C:\Program Files\RealVNC\VNC Server\vncserverui.exe"
set "VNC_AGENT=C:\Program Files\RealVNC\VNC Server\vncagent.exe"
set "VNC_GUI_HELPER=C:\Program Files\RealVNC\VNC Server\vncguihelper.exe"
set "VNC_LICENSE=C:\Program Files\RealVNC\VNC Server\vnclicense.exe"
set "VNC_LICENSE_HELPER=C:\Program Files\RealVNC\VNC Server\vnclicensehelper.exe"
set "VNC_LICENSE_WIZ=C:\Program Files\RealVNC\VNC Server\vnclicensewiz.exe"
set "VNC_PASSWD=C:\Program Files\RealVNC\VNC Server\vncpasswd.exe"
set "VNC_VIEWER=C:\Program Files\RealVNC\VNC Viewer\vncviewer.exe"

set "MISSING_EXE=0"
call :VerifyExe "%CHROME_EXE%" "Google Chrome"
call :VerifyExe "%CHROME_PROXY_EXE%" "Google Chrome Proxy"
call :VerifyExe "%VNC_SERVER%" "RealVNC Server"
call :VerifyExe "%VNC_SERVER_UI%" "RealVNC Server UI"
call :VerifyExe "%VNC_AGENT%" "RealVNC Agent"
call :VerifyExe "%VNC_GUI_HELPER%" "RealVNC GUI Helper"
call :VerifyExe "%VNC_LICENSE%" "RealVNC License"
call :VerifyExe "%VNC_LICENSE_HELPER%" "RealVNC License Helper"
call :VerifyExe "%VNC_LICENSE_WIZ%" "RealVNC License Wizard"
call :VerifyExe "%VNC_PASSWD%" "RealVNC Password Tool"
call :VerifyExe "%VNC_VIEWER%" "RealVNC Viewer"

if "%MISSING_EXE%"=="1" (
    call :Log "[CRITICAL] One or more required application executables were not found. Aborting before making any changes."
    echo.
    echo [ABORTED] Missing required executable(s). See log: %LOG_FILE%
    pause
    exit /b 1
)

:: ----------------------------------------------------------------------------
:: 6. PROMPT FOR AND VALIDATE MICKEYSHARE EXECUTABLE (+ OPTIONAL HELPER)
:: ----------------------------------------------------------------------------
set "MICKEYSHARE_PATH="
set "MICKEYSHARE_HELPER="

:AskMickeyShare
echo.
echo ============================================================================
echo MickeyShare (Portable Application) Executable Selection
echo ============================================================================
echo MickeyShare is portable and may be located anywhere on disk.
echo Please provide the FULL path to MicKeYShare.exe (not just its folder).
echo.
if "%HAS_PS%"=="1" (
    set "MS_CHOICE="
    set /p "MS_CHOICE=Choose [B] Browse for MicKeYShare.exe or [E] Enter path manually (B/E): "
    if /i "%MS_CHOICE%"=="B" (
        for /f "usebackq delims=" %%F in (`powershell.exe -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Select MicKeYShare.exe'; $d.Filter = 'MickeyShare Executable (MicKeYShare.exe)|MicKeYShare.exe|All Executables (*.exe)|*.exe'; if ($d.ShowDialog() -eq 'OK') { $d.FileName }"`) do set "MICKEYSHARE_PATH=%%F"
    ) else (
        set /p "MICKEYSHARE_PATH=Enter full path to MicKeYShare.exe: "
    )
) else (
    set /p "MICKEYSHARE_PATH=Enter full path to MicKeYShare.exe: "
)

call :StripQuotes MICKEYSHARE_PATH
if "%MICKEYSHARE_PATH%"=="" (
    echo [ERROR] Path cannot be empty.
    goto :AskMickeyShare
)
if exist "%MICKEYSHARE_PATH%\*" (
    echo [ERROR] You entered a folder path, not an executable file: "%MICKEYSHARE_PATH%"
    goto :AskMickeyShare
)
if not exist "%MICKEYSHARE_PATH%" (
    echo [ERROR] File does not exist: "%MICKEYSHARE_PATH%"
    goto :AskMickeyShare
)
for %%F in ("%MICKEYSHARE_PATH%") do (
    if /i not "%%~xF"==".exe" (
        echo [ERROR] Selected file is not a .exe executable: "%MICKEYSHARE_PATH%"
        goto :AskMickeyShare
    )
    if /i not "%%~nxF"=="MicKeYShare.exe" (
        echo [WARNING] Filename is "%%~nxF" rather than "MicKeYShare.exe".
        set "CONFIRM_NAME="
        set /p "CONFIRM_NAME=Use this executable anyway? (Y/N): "
        if /i not "%CONFIRM_NAME%"=="Y" goto :AskMickeyShare
    )
)
call :Log "Validated MickeyShare executable: %MICKEYSHARE_PATH%"

echo.
set "HELPER_CHOICE="
set /p "HELPER_CHOICE=Does MickeyShare launch a separate helper/listener .exe for its web server? (Y/N, default N): "
if /i not "%HELPER_CHOICE%"=="Y" goto :AfterHelperPrompt

echo.
set "SHOW_LISTENERS="
set /p "SHOW_LISTENERS=Would you like to list currently listening TCP processes to help identify it? (Y/N): "
if /i "%SHOW_LISTENERS%"=="Y" (
    echo.
    echo --- Currently Listening TCP Processes ---
    if "%HAS_NETSECURITY%"=="1" (
        powershell.exe -NoProfile -Command "Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess,@{N='Process';E={(Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Path}} | Format-Table -AutoSize"
    ) else (
        netstat -ano -p tcp | findstr /i "LISTENING"
        echo.
        echo Use Task Manager or "tasklist /fi \"PID eq ^<PID^>\"" to map PIDs to executable paths.
    )
    echo -----------------------------------------
)

:AskHelperPath
set "MICKEYSHARE_HELPER="
set /p "MICKEYSHARE_HELPER=Enter full path to the MickeyShare helper .exe (or leave blank to skip): "
call :StripQuotes MICKEYSHARE_HELPER
if "%MICKEYSHARE_HELPER%"=="" goto :AfterHelperPrompt
if exist "%MICKEYSHARE_HELPER%\*" (
    echo [ERROR] Folder path entered instead of .exe file.
    goto :AskHelperPath
)
if not exist "%MICKEYSHARE_HELPER%" (
    echo [ERROR] Helper executable not found: "%MICKEYSHARE_HELPER%"
    goto :AskHelperPath
)
call :Log "Validated MickeyShare helper executable: %MICKEYSHARE_HELPER%"

:AfterHelperPrompt

:: ----------------------------------------------------------------------------
:: 7. BACKUP EXISTING FIREWALL POLICY AND NETWORK STATE (BEFORE ANY CHANGES)
:: ----------------------------------------------------------------------------
call :Log "Starting pre-change firewall backup..."
set "BACKUP_TARGET=%ORIGINAL_WFW%"

if not exist "%ORIGINAL_WFW%" goto :DoExport

echo.
echo [NOTICE] An original firewall backup already exists:
echo          %ORIGINAL_WFW%
echo          (This is a firewall-policy backup, not a full Windows system image.)
set "BK_ACTION="
set /p "BK_ACTION=Keep existing original backup [K] (Recommended) or Overwrite [O]? (K/O): "
if /i not "%BK_ACTION%"=="O" (
    call :Log "Preserving existing original backup; saving timestamped pre-apply snapshot."
    set "BACKUP_TARGET=%BACKUP_DIR%\pre_apply_%TS%.wfw"
    goto :DoExport
)
set "BK_CONFIRM="
set /p "BK_CONFIRM=Type OVERWRITE in capitals to confirm overwriting the original backup: "
if "%BK_CONFIRM%"=="OVERWRITE" (
    call :Log "User explicitly confirmed overwriting original backup."
    del /f /q "%ORIGINAL_WFW%" >nul 2>&1
    set "BACKUP_TARGET=%ORIGINAL_WFW%"
) else (
    call :Log "Overwrite not confirmed. Preserving original backup; saving timestamped snapshot."
    set "BACKUP_TARGET=%BACKUP_DIR%\pre_apply_%TS%.wfw"
)

:DoExport
call :Log "Exporting firewall policy to: %BACKUP_TARGET%"
netsh advfirewall export "%BACKUP_TARGET%" >> "%LOG_FILE%" 2>&1
set "RC=%errorlevel%"
call :Log "netsh advfirewall export exit code: %RC%"
if %RC% neq 0 (
    call :Log "[CRITICAL] Firewall export failed. No firewall changes were made."
    echo [ERROR] Firewall backup failed! Aborting. See %LOG_FILE%
    pause
    exit /b 1
)

if not exist "%BACKUP_TARGET%" (
    call :Log "[CRITICAL] Backup file missing after export: %BACKUP_TARGET%"
    pause
    exit /b 1
)
for %%S in ("%BACKUP_TARGET%") do set "BK_SIZE=%%~zS"
if %BK_SIZE% leq 0 (
    call :Log "[CRITICAL] Backup file is empty (0 bytes): %BACKUP_TARGET%"
    pause
    exit /b 1
)
call :Log "Verified backup file exists and is non-empty (%BK_SIZE% bytes)."

if not exist "%ORIGINAL_PROFILES%" (
    netsh advfirewall show allprofiles > "%ORIGINAL_PROFILES%" 2>&1
    call :Log "Saved original firewall profiles to: %ORIGINAL_PROFILES%"
)
netsh advfirewall show allprofiles > "%BACKUP_DIR%\profiles_before_%TS%.txt" 2>&1

if not exist "%ORIGINAL_NETINFO%" (
    call :SaveNetworkInfo "%ORIGINAL_NETINFO%"
    call :Log "Saved original network profile info to: %ORIGINAL_NETINFO%"
)
call :SaveNetworkInfo "%BACKUP_DIR%\netinfo_before_%TS%.txt"

if not exist "%ORIGINAL_WFW%" (
    call :Log "[CRITICAL] Original backup %ORIGINAL_WFW% is missing. Aborting."
    pause
    exit /b 1
)

:: ----------------------------------------------------------------------------
:: 8. APPLY DEFAULT-DENY FIREWALL POLICY (WITH AUTOMATIC ROLLBACK ON FAILURE)
:: ----------------------------------------------------------------------------
call :Log "------------------------------------------------------------------------"
call :Log "Applying strict default-deny firewall policy..."
set "CRITICAL_FAILED=0"

call :RunLogged "netsh advfirewall set domainprofile state on"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :RunLogged "netsh advfirewall set domainprofile firewallpolicy blockinbound,blockoutbound"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

call :RunLogged "netsh advfirewall set privateprofile state on"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :RunLogged "netsh advfirewall set privateprofile firewallpolicy blockinbound,blockoutbound"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

call :RunLogged "netsh advfirewall set publicprofile state on"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :RunLogged "netsh advfirewall set publicprofile firewallpolicy blockinbound,blockoutbound"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

:: ----------------------------------------------------------------------------
:: 9. DISABLE EXISTING ENABLED LOCAL ALLOW RULES (PREVENT ALLOWLIST BYPASS)
:: ----------------------------------------------------------------------------
call :Log "Disabling existing enabled local firewall Allow rules (excluding ChromeOnlyFW_*)..."
if "%HAS_NETSECURITY%"=="1" goto :DisableRules_NetSecurity
if "%HAS_FWCOM%"=="1" goto :DisableRules_Com

call :Log "[CRITICAL] Neither NetSecurity nor HNetCfg.FwPolicy2 PowerShell is available to safely disable existing local Allow rules."
goto :RollbackAndExit

:DisableRules_NetSecurity
call :Log "Using PowerShell NetSecurity (Win 10/11) to disable existing enabled local Allow rules..."
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Get-NetFirewallRule -PolicyStore PersistentStore | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' -and $_.DisplayName -notlike 'ChromeOnlyFW_*' } | Disable-NetFirewallRule" >> "%LOG_FILE%" 2>&1
set "RC=%errorlevel%"
call :Log "Disable existing Allow rules (NetSecurity) exit code: %RC%"
if %RC% neq 0 goto :RollbackAndExit
goto :DisableRules_Done

:DisableRules_Com
call :Log "NetSecurity unavailable (Windows 7). Using HNetCfg.FwPolicy2 COM API to disable existing enabled Allow rules..."
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$fw = New-Object -ComObject HNetCfg.FwPolicy2; foreach ($r in $fw.Rules) { if ($r.Enabled -and $r.Action -eq 1 -and $r.Name -notlike 'ChromeOnlyFW_*') { $r.Enabled = $false } }" >> "%LOG_FILE%" 2>&1
set "RC=%errorlevel%"
call :Log "Disable existing Allow rules (HNetCfg.FwPolicy2) exit code: %RC%"
if %RC% neq 0 goto :RollbackAndExit

:DisableRules_Done

:: ----------------------------------------------------------------------------
:: 10. CREATE IDEMPOTENT ALLOWLIST RULES
:: ----------------------------------------------------------------------------
call :Log "Creating allowlist rules (idempotent: existing ChromeOnlyFW_* rules replaced)..."

:: --- Google Chrome (Internet Allow: TCP + UDP) ---
call :AddRule "ChromeOnlyFW_Chrome_Out_TCP" "dir=out action=allow program=@@Q@@%CHROME_EXE%@@Q@@ protocol=tcp profile=any enable=yes description=@@Q@@Allow Google Chrome outbound TCP@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_Chrome_Out_UDP" "dir=out action=allow program=@@Q@@%CHROME_EXE%@@Q@@ protocol=udp profile=any enable=yes description=@@Q@@Allow Google Chrome outbound UDP (QUIC/DoH/WebRTC)@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_ChromeProxy_Out_TCP" "dir=out action=allow program=@@Q@@%CHROME_PROXY_EXE%@@Q@@ protocol=tcp profile=any enable=yes description=@@Q@@Allow Chrome Proxy outbound TCP@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_ChromeProxy_Out_UDP" "dir=out action=allow program=@@Q@@%CHROME_PROXY_EXE%@@Q@@ protocol=udp profile=any enable=yes description=@@Q@@Allow Chrome Proxy outbound UDP@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

:: --- Windows DHCP Client (DHCPv4 + DHCPv6) ---
call :AddRule "ChromeOnlyFW_DHCPv4_Out" "dir=out action=allow service=dhcp program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp localport=68 remoteport=67 profile=any enable=yes description=@@Q@@Allow Windows DHCPv4 Client outbound@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_DHCPv4_In" "dir=in action=allow service=dhcp program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp localport=68 remoteport=67 profile=any enable=yes description=@@Q@@Allow Windows DHCPv4 Client inbound@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_DHCPv6_Out" "dir=out action=allow service=dhcp program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp localport=546 remoteport=547 remoteip=fe80::/64,ff02::1:2 profile=any enable=yes description=@@Q@@Allow Windows DHCPv6 Client outbound@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_DHCPv6_In" "dir=in action=allow service=dhcp program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp localport=546 remoteport=547 remoteip=fe80::/64 profile=any enable=yes description=@@Q@@Allow Windows DHCPv6 Client inbound@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

:: --- Windows DNS Client (Scoped to LocalSubnet) ---
call :AddRule "ChromeOnlyFW_DNS_Out_UDP" "dir=out action=allow service=dnscache program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp remoteport=53 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow Windows DNS Client UDP to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_DNS_Out_TCP" "dir=out action=allow service=dnscache program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=tcp remoteport=53 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow Windows DNS Client TCP to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

:: --- Windows Explorer SMB File Sharing (LAN-Only: LocalSubnet) ---
call :AddRule "ChromeOnlyFW_SMB_In_TCP445" "dir=in action=allow program=@@Q@@System@@Q@@ protocol=tcp localport=445 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow SMBv2/v3 inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_SMB_Out_TCP445" "dir=out action=allow program=@@Q@@System@@Q@@ protocol=tcp remoteport=445 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow SMBv2/v3 outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

:: --- NetBIOS Local Discovery & Legacy SMB (LAN-Only: LocalSubnet) ---
call :AddRule "ChromeOnlyFW_NB_Name_In" "dir=in action=allow program=@@Q@@System@@Q@@ protocol=udp localport=137 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow NetBIOS Name inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_NB_Name_Out" "dir=out action=allow program=@@Q@@System@@Q@@ protocol=udp remoteport=137 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow NetBIOS Name outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_NB_Datagram_In" "dir=in action=allow program=@@Q@@System@@Q@@ protocol=udp localport=138 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow NetBIOS Datagram inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_NB_Datagram_Out" "dir=out action=allow program=@@Q@@System@@Q@@ protocol=udp remoteport=138 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow NetBIOS Datagram outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_NB_Session_In" "dir=in action=allow program=@@Q@@System@@Q@@ protocol=tcp localport=139 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow NetBIOS Session inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_NB_Session_Out" "dir=out action=allow program=@@Q@@System@@Q@@ protocol=tcp remoteport=139 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow NetBIOS Session outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

:: --- Windows Network Discovery: WSD, SSDP, mDNS (LAN-Only: LocalSubnet) ---
call :AddRule "ChromeOnlyFW_WSD_Host_UDP3702_In" "dir=in action=allow service=fdphost program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp localport=3702 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow WSD Function Discovery Host inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_WSD_Host_UDP3702_Out" "dir=out action=allow service=fdphost program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp remoteport=3702 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow WSD Function Discovery Host outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_WSD_ResPub_UDP3702_In" "dir=in action=allow service=fdrespub program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp localport=3702 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow WSD Resource Publication inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_WSD_ResPub_UDP3702_Out" "dir=out action=allow service=fdrespub program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp remoteport=3702 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow WSD Resource Publication outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_WSD_TCP5357_In" "dir=in action=allow program=@@Q@@System@@Q@@ protocol=tcp localport=5357 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow WSD HTTP/TCP 5357 inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_WSD_TCP5357_Out" "dir=out action=allow program=@@Q@@System@@Q@@ protocol=tcp remoteport=5357 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow WSD HTTP/TCP 5357 outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_SSDP_UDP1900_In" "dir=in action=allow service=ssdpsrv program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp localport=1900 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow SSDP Discovery inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_SSDP_UDP1900_Out" "dir=out action=allow service=ssdpsrv program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp remoteport=1900 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow SSDP Discovery outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_mDNS_UDP5353_In" "dir=in action=allow service=dnscache program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp localport=5353 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow mDNS inbound from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_mDNS_UDP5353_Out" "dir=out action=allow service=dnscache program=@@Q@@%SystemRoot%\system32\svchost.exe@@Q@@ protocol=udp remoteport=5353 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow mDNS outbound to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

:: --- MickeyShare Portable Web File Sharing (LAN-Only: LocalSubnet, Dynamic TCP Ports) ---
call :AddRule "ChromeOnlyFW_MickeyShare_In_TCP" "dir=in action=allow program=@@Q@@%MICKEYSHARE_PATH%@@Q@@ protocol=tcp localport=any remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow MickeyShare inbound TCP on dynamic ports from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_MickeyShare_Out_TCP" "dir=out action=allow program=@@Q@@%MICKEYSHARE_PATH%@@Q@@ protocol=tcp remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow MickeyShare outbound TCP to LocalSubnet only@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

if "%MICKEYSHARE_HELPER%"=="" goto :SkipHelper
call :AddRule "ChromeOnlyFW_MickeyShareHelper_In_TCP" "dir=in action=allow program=@@Q@@%MICKEYSHARE_HELPER%@@Q@@ protocol=tcp localport=any remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow MickeyShare helper inbound TCP from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_MickeyShareHelper_Out_TCP" "dir=out action=allow program=@@Q@@%MICKEYSHARE_HELPER%@@Q@@ protocol=tcp remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow MickeyShare helper outbound TCP to LocalSubnet only@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
:SkipHelper

:: --- RealVNC Server & Viewer (LAN-Only: LocalSubnet, TCP 5900-5999) ---
call :AddRule "ChromeOnlyFW_RealVNC_Server_In_TCP" "dir=in action=allow program=@@Q@@%VNC_SERVER%@@Q@@ protocol=tcp localport=5900-5999 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow RealVNC Server inbound TCP 5900-5999 from LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit
call :AddRule "ChromeOnlyFW_RealVNC_Viewer_Out_TCP" "dir=out action=allow program=@@Q@@%VNC_VIEWER%@@Q@@ protocol=tcp remoteport=5900-5999 remoteip=localsubnet profile=any enable=yes description=@@Q@@Allow RealVNC Viewer outbound TCP 5900-5999 to LocalSubnet@@Q@@"
if %CRITICAL_FAILED% equ 1 goto :RollbackAndExit

:: ----------------------------------------------------------------------------
:: 11. FINAL VERIFICATION AND STATUS REPORT
:: ----------------------------------------------------------------------------
call :Log "Verifying resulting firewall profile states..."
netsh advfirewall show allprofiles >> "%LOG_FILE%" 2>&1

echo.
echo ============================================================================
echo [SUCCESS] Chrome-Only Internet Firewall with LAN Allowlist Applied!
echo ============================================================================
echo   OS Detected       : %OS_NAME% (Build %OS_BUILD%)
echo   Default Inbound   : BLOCK (Domain, Private, Public)
echo   Default Outbound  : BLOCK (Domain, Private, Public)
echo   Chrome Internet   : ALLOWED (chrome.exe, chrome_proxy.exe)
echo   Windows DHCP/DNS  : ALLOWED (DHCP client; DNS scoped to LocalSubnet)
echo   Windows SMB/Disc  : ALLOWED (LocalSubnet only: TCP 445, NetBIOS, WSD, SSDP, mDNS)
echo   MickeyShare       : ALLOWED (LocalSubnet only: %MICKEYSHARE_PATH%)
if not "%MICKEYSHARE_HELPER%"=="" echo   MickeyShare Helper: ALLOWED (LocalSubnet only: %MICKEYSHARE_HELPER%)
echo   RealVNC Server    : ALLOWED (LocalSubnet only: TCP 5900-5999)
echo   RealVNC Viewer    : ALLOWED (LocalSubnet only: TCP 5900-5999)
echo   Everything Else   : BLOCKED
echo.
echo   Original Backup   : %ORIGINAL_WFW%
echo   Operation Log     : %LOG_FILE%
echo   (Note: Backup is a firewall policy export, not a full Windows system image.)
echo ============================================================================
call :Log "Apply completed successfully."
pause
exit /b 0

:: ============================================================================
:: AUTOMATIC ROLLBACK HANDLER
:: ============================================================================
:RollbackAndExit
call :Log "[CRITICAL] A critical firewall configuration step failed. Initiating automatic rollback..."
echo.
echo [ERROR] Configuration failed partway through! Restoring original firewall backup...
netsh advfirewall import "%ORIGINAL_WFW%" >> "%LOG_FILE%" 2>&1
set "RB_RC=%errorlevel%"
call :Log "Automatic rollback (netsh advfirewall import) exit code: %RB_RC%"
if %RB_RC% equ 0 (
    echo [ROLLBACK OK] Original firewall policy was restored from %ORIGINAL_WFW%.
) else (
    echo [ROLLBACK FAILED] Automatic restore failed! Manually run 02_RESTORE_ORIGINAL.bat.
)
echo See log for details: %LOG_FILE%
pause
exit /b 1

:: ============================================================================
:: SUBROUTINES
:: ============================================================================
:GetTimestamp
set "%~1="
where powershell.exe >nul 2>&1
if %errorlevel% equ 0 (
    for /f %%T in ('powershell.exe -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss" 2^>nul') do set "%~1=%%T"
)
if not defined %~1 (
    set "RAW_DATE=%DATE:~-4%%DATE:~-10,2%%DATE:~-7,2%"
    set "RAW_TIME=%TIME: =0%"
    set "RAW_TIME=%RAW_TIME::=%"
    set "RAW_TIME=%RAW_TIME:.=%"
    set "%~1=%RAW_DATE%_%RAW_TIME:~0,6%"
)
exit /b 0

:Log
setlocal EnableDelayedExpansion
set "MSG=%~1"
echo [!TIME!] !MSG!
>> "%LOG_FILE%" echo [!DATE! !TIME!] !MSG!
endlocal
exit /b 0

:VerifyExe
set "EXE_PATH=%~1"
set "EXE_LABEL=%~2"
if not exist "%EXE_PATH%" (
    call :Log "[MISSING] %EXE_LABEL%: %EXE_PATH%"
    echo [MISSING] %EXE_LABEL%: %EXE_PATH%
    set "MISSING_EXE=1"
) else (
    call :Log "[OK] Found %EXE_LABEL%: %EXE_PATH%"
)
exit /b 0

:StripQuotes
setlocal EnableDelayedExpansion
set "VAL=!%~1!"
set "VAL=!VAL:"=!"
endlocal & set "%~1=%VAL%"
exit /b 0

:RunLogged
set "CMD=%~1"
call :Log "EXEC: %CMD%"
%CMD% >> "%LOG_FILE%" 2>&1
set "RC=%errorlevel%"
call :Log "EXIT CODE: %RC%"
if %RC% neq 0 set "CRITICAL_FAILED=1"
exit /b %RC%

:AddRule
setlocal EnableDelayedExpansion
set "RNAME=%~1"
set "RARGS=%~2"
set "RARGS=!RARGS:@@Q@@="!"
netsh advfirewall firewall delete rule name="!RNAME!" >nul 2>&1
>> "%LOG_FILE%" echo [!DATE! !TIME!] ADD RULE [!RNAME!]: netsh advfirewall firewall add rule name="!RNAME!" !RARGS!
netsh advfirewall firewall add rule name="!RNAME!" !RARGS! >> "%LOG_FILE%" 2>&1
set "RC=!errorlevel!"
>> "%LOG_FILE%" echo [!DATE! !TIME!] EXIT CODE [!RNAME!]: !RC!
if !RC! neq 0 (
    endlocal & set "CRITICAL_FAILED=1"
    exit /b 1
)
endlocal
exit /b 0

:SaveNetworkInfo
set "OUT_FILE=%~1"
(
    echo === IPCONFIG /ALL ===
    ipconfig /all
    echo.
    echo === ROUTE PRINT ===
    route print
    echo.
    echo === WLAN INTERFACES ===
    netsh wlan show interfaces
    echo.
    echo === NETWORK PROFILES ===
    if "%HAS_PS%"=="1" (
        powershell.exe -NoProfile -Command "if (Get-Command Get-NetConnectionProfile -ErrorAction SilentlyContinue) { Get-NetConnectionProfile | Format-List }" 2>nul
    )
    reg query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\NetworkList\Profiles" /s 2>nul
) > "%OUT_FILE%" 2>&1
exit /b 0
