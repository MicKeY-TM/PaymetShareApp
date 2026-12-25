@echo off
setlocal EnableExtensions DisableDelayedExpansion

:: ============================================================================
:: 02_RESTORE_ORIGINAL.bat
:: Restore Original Windows Firewall Policy from Saved Backup
:: Compatible with: Windows 7, Windows 10, Windows 11
:: ============================================================================

title Windows Chrome-Only Internet Firewall - Restore Original Policy

set "BACKUP_DIR=C:\ChromeOnlyFirewallBackup"
set "ORIGINAL_WFW=%BACKUP_DIR%\original_firewall_policy.wfw"

:: ----------------------------------------------------------------------------
:: 1. CHECK / REQUEST ADMINISTRATOR PRIVILEGES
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
:: 2. INITIALIZE TIMESTAMPED RESTORE LOG
:: ----------------------------------------------------------------------------
call :GetTimestamp TS
if not exist "%BACKUP_DIR%" (
    echo [ERROR] Backup directory does not exist: %BACKUP_DIR%
    echo         Cannot locate original firewall policy backup.
    pause
    exit /b 1
)

set "LOG_FILE=%BACKUP_DIR%\restore_%TS%.log"
call :Log "========================================================================"
call :Log "Windows Firewall Restore Started (%TS%)"
call :Log "Script: %~f0"
call :Log "Target Original Backup: %ORIGINAL_WFW%"
call :Log "NOTE: This restores the saved Windows Firewall policy, NOT a full system image."
call :Log "========================================================================"

:: ----------------------------------------------------------------------------
:: 3. LOCATE AND VALIDATE ORIGINAL BACKUP FILE
:: ----------------------------------------------------------------------------
if not exist "%ORIGINAL_WFW%" (
    call :Log "[CRITICAL] Original backup file not found: %ORIGINAL_WFW%"
    echo.
    echo [ERROR] Original firewall backup not found:
    echo         %ORIGINAL_WFW%
    echo         No changes were made.
    pause
    exit /b 1
)

for %%S in ("%ORIGINAL_WFW%") do set "BK_SIZE=%%~zS"
if %BK_SIZE% leq 0 (
    call :Log "[CRITICAL] Original backup file is empty (0 bytes): %ORIGINAL_WFW%"
    echo.
    echo [ERROR] Original firewall backup is empty (0 bytes):
    echo         %ORIGINAL_WFW%
    echo         No changes were made.
    pause
    exit /b 1
)
call :Log "Validated original backup file (%BK_SIZE% bytes)."

where netsh.exe >nul 2>&1
if %errorlevel% neq 0 (
    call :Log "[CRITICAL] netsh.exe not found."
    echo [ERROR] netsh.exe not found.
    pause
    exit /b 1
)

:: ----------------------------------------------------------------------------
:: 4. IMPORT ORIGINAL FIREWALL POLICY (PRESERVING ALL BACKUP FILES)
:: ----------------------------------------------------------------------------
call :Log "Importing original firewall policy via: netsh advfirewall import \"%ORIGINAL_WFW%\""
netsh advfirewall import "%ORIGINAL_WFW%" >> "%LOG_FILE%" 2>&1
set "RC=%errorlevel%"
call :Log "netsh advfirewall import exit code: %RC%"

if %RC% neq 0 (
    call :Log "[CRITICAL] Failed to import original firewall policy (Exit Code: %RC%)."
    echo.
    echo [ERROR] Failed to restore original firewall policy! (Exit Code: %RC%)
    echo         See log for details: %LOG_FILE%
    pause
    exit /b 1
)

:: ----------------------------------------------------------------------------
:: 5. VERIFY RESULTING FIREWALL PROFILES
:: ----------------------------------------------------------------------------
call :Log "Verifying resulting firewall profiles..."
netsh advfirewall show allprofiles > "%BACKUP_DIR%\profiles_after_restore_%TS%.txt" 2>&1
set "V_RC=%errorlevel%"
type "%BACKUP_DIR%\profiles_after_restore_%TS%.txt" >> "%LOG_FILE%" 2>&1

if %V_RC% neq 0 (
    call :Log "[WARNING] Profile verification command returned exit code %V_RC%."
)

echo.
echo ============================================================================
echo [SUCCESS] Original Windows Firewall Policy Restored!
echo ============================================================================
echo   Restored From : %ORIGINAL_WFW% (%BK_SIZE% bytes)
echo   Backup Files  : Preserved in %BACKUP_DIR% (not deleted)
echo   Restore Log   : %LOG_FILE%
echo.
echo   Current Firewall Profile Summary:
echo   ---------------------------------
netsh advfirewall show allprofiles | findstr /i "Profile Settings: State Firewall Policy"
echo ============================================================================
call :Log "Restore completed successfully. All backup files preserved."
pause
exit /b 0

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
