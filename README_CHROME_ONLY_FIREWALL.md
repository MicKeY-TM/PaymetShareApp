# Windows Chrome-Only Internet Firewall with LAN Allowlist

A strict, reversible, application-based Windows Firewall configuration for **Windows 7**, **Windows 10**, and **Windows 11**.

## Files

1. **`01_APPLY_CHROME_ONLY.bat`** — Validates prerequisites, backs up the existing Windows Firewall policy, enforces default-deny inbound/outbound on all profiles, disables existing enabled local Allow rules, and applies the strict Chrome + LAN allowlist.
2. **`02_RESTORE_ORIGINAL.bat`** — Imports the original saved firewall policy (`C:\ChromeOnlyFirewallBackup\original_firewall_policy.wfw`) and verifies the restored profiles while preserving all backup files.

---

## Effective Policy Summary

| Traffic / Application | Direction | Scope | Action |
| :--- | :--- | :--- | :--- |
| **Default Policy** (Domain, Private, Public) | Inbound & Outbound | Any | **BLOCK** |
| **Google Chrome** (`chrome.exe`, `chrome_proxy.exe`) | Outbound (TCP & UDP) | Internet (`Any`) | **ALLOW** |
| **Windows DHCP Client** (`service=dhcp`) | In & Out (UDP 67/68, 546/547) | DHCP / Link-local | **ALLOW** |
| **Windows DNS Client** (`service=dnscache`) | Outbound (TCP/UDP 53) | `LocalSubnet` | **ALLOW** |
| **Windows SMB File Sharing** (`System`) | In & Out (TCP 445) | `LocalSubnet` | **ALLOW** |
| **NetBIOS / Network Discovery** (NB, WSD, SSDP, mDNS) | In & Out (LAN discovery ports) | `LocalSubnet` | **ALLOW** |
| **MickeyShare** (`MicKeYShare.exe` + optional helper) | In & Out (TCP, dynamic ports) | `LocalSubnet` | **ALLOW** |
| **RealVNC Server** (`vncserver.exe`) | Inbound (TCP 5900–5999) | `LocalSubnet` | **ALLOW** |
| **RealVNC Viewer** (`vncviewer.exe`) | Outbound (TCP 5900–5999) | `LocalSubnet` | **ALLOW** |
| **Everything Else** (Edge, Firefox, curl, Windows Update, `svchost.exe`, VNC licensing, etc.) | Inbound & Outbound | Any | **BLOCK** |

---

## Backup & Restore Notes

- Backups are stored in `C:\ChromeOnlyFirewallBackup\`.
- **`original_firewall_policy.wfw`** is never overwritten on subsequent Apply runs unless you explicitly type `OVERWRITE`.
- **Important:** This is a **Windows Firewall policy backup** (`netsh advfirewall export`), **not** a full Windows system image.
- `02_RESTORE_ORIGINAL.bat` uses `netsh advfirewall import` (never `netsh advfirewall reset`) and preserves all backup files and logs.

---

## Windows 7 vs. Windows 10 / 11 Compatibility

| Feature | Windows 7 | Windows 10 / 11 |
| :--- | :--- | :--- |
| `netsh advfirewall` (export, import, set profile, add/delete rule, `LocalSubnet`) | Supported | Supported |
| Disabling existing local Allow rules | Uses `HNetCfg.FwPolicy2` COM API via PowerShell 2.0 | Uses `NetSecurity` (`Get-NetFirewallRule` / `Disable-NetFirewallRule`) |
| Network profile capture | `ipconfig`, `route`, `netsh wlan`, Registry `NetworkList` | Same + `Get-NetConnectionProfile` |
| Listening port inspection | `netstat -ano -p tcp` + `tasklist` | `Get-NetTCPConnection -State Listen` or `netstat -ano` |
| Open-file browse dialog for `MicKeYShare.exe` | Supported (if PowerShell + WinForms present) | Supported |

---

## Important Security & Networking Notes

### 1. Chrome Secure DNS (DoH) Implications
- Windows DNS Client (`dnscache`) is restricted to `remoteip=localsubnet` on port 53 so arbitrary applications cannot exfiltrate data over public DNS.
- If a mobile hotspot or router assigns a local gateway DNS (e.g. `192.168.43.1`), OS-level DNS works normally.
- If a hotspot assigns an external DNS server (e.g. `8.8.8.8`), OS-level `dnscache` queries to `8.8.8.8` will be blocked by `LocalSubnet`. However, **Chrome's built-in Secure DNS (DNS-over-HTTPS / DoH)** uses Chrome's own allowed TCP/UDP 443 outbound rule, so Chrome can still resolve public websites even when OS-level off-subnet DNS is blocked.

### 2. Wi-Fi Network Profile (`Public` vs. `Private`)
- These scripts **do not** force your Wi-Fi network profile to `Private`.
- Instead, all LAN rules (`SMB`, `NetBIOS`, `WSD`, `SSDP`, `mDNS`, `MickeyShare`, `RealVNC`) apply across `profile=any` and are strictly bounded to **`remoteip=localsubnet`**.
- **Security Implication:** If you connect to an untrusted public Wi-Fi (e.g., café or airport), other devices on that *same* local Wi-Fi subnet could attempt to reach your SMB, MickeyShare, or VNC ports while the firewall is active. Always disconnect or restore/disable sharing when on untrusted public networks.

### 3. Mobile Hotspot / Router Client Isolation
- All LAN rules use the dynamic Windows **`LocalSubnet`** keyword rather than hardcoded IP ranges (`192.168.x.x`, `10.x.x.x`), so switching between Android/iPhone hotspots works automatically.
- However, many public routers and some mobile hotspots enable **AP / Client Isolation**, which drops peer-to-peer traffic between connected devices at the Wi-Fi access point layer. If LAN sharing fails on a specific hotspot despite matching `LocalSubnet` rules, check whether Client Isolation is enabled on that hotspot/router.

### 4. RealVNC Additional LAN Ports
- By default, RealVNC Server listens on **TCP 5900–5999** (RFB protocol), which is allowed from `LocalSubnet` for `vncserver.exe`.
- Optional RealVNC features (disabled/not required by default) include:
  - **UDP 5900** (if RealVNC's optional UDP transport is explicitly enabled in VNC Server Options).
  - **TCP 5800** (legacy Java/HTTP viewer, deprecated).
  - **UDP 5353** (mDNS LAN discovery, already permitted on `LocalSubnet` for `dnscache`).
- Licensing utilities (`vnclicense.exe`, `vnclicensehelper.exe`, `vnclicensewiz.exe`) and `vncpasswd.exe` are intentionally **not** granted Internet access.

---

## Testing & Verification Checklist

Run these checks after executing `01_APPLY_CHROME_ONLY.bat`:

1. **Chrome Internet Access:** Open Google Chrome and browse to `https://www.google.com` and `https://example.com` -> **Must succeed**.
2. **CMD `curl` Blocked:** Run `curl https://example.com` in Command Prompt -> **Must fail / be blocked**.
3. **Microsoft Edge Blocked:** Open Microsoft Edge and navigate to any website -> **Must fail / be blocked**.
4. **Windows Update Blocked:** Open Settings -> Windows Update -> Check for updates -> **Must fail to reach public Internet**.
5. **SMB Sharing Between Laptops:** From another device on the same LAN/hotspot, access a shared folder on this PC (and vice versa) -> **Must succeed**.
6. **Windows Explorer UNC Access:** Open Windows Explorer and navigate to `\\<LAN-IP>\<ShareName>` -> **Must succeed**.
7. **MickeyShare QR Code Access:** Start `MicKeYShare.exe`, scan the QR code from a phone/tablet on the same LAN/hotspot -> **Web UI must load**.
8. **MickeyShare Upload & Download:** Upload a file from the phone/LAN device and download a file back -> **Must succeed**.
9. **RealVNC LAN Connection:** Connect from VNC Viewer on another LAN device to this PC's `<LAN-IP>:5900` (and test outbound from `vncviewer.exe` to another LAN VNC Server) -> **Must succeed**.
10. **Hotspot Subnet Switching:** Disconnect from one mobile hotspot (e.g. `192.168.43.x`) and connect to another (e.g. `172.20.10.x` or `10.x.x.x`) -> **LAN rules adapt automatically without editing scripts**.
11. **Public Internet Isolation:** Verify from an external network (or port-check tool) that SMB (445), RealVNC (5900), and MickeyShare are unreachable from the public Internet -> **Must be blocked**.
12. **Restore Original Policy:** Run `02_RESTORE_ORIGINAL.bat` as Administrator -> **Original firewall policy is restored, Edge/curl work again, and `C:\ChromeOnlyFirewallBackup\` files remain intact**.

### Commands to Inspect Listening Processes & Ports

**Windows 10 / 11 (PowerShell):**
```powershell
Get-NetTCPConnection -State Listen | Select-Object LocalAddress, LocalPort, OwningProcess, @{N='Process';E={(Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Path}} | Format-Table -AutoSize
```

**Windows 7 / 10 / 11 (Command Prompt):**
```cmd
netstat -ano -p tcp | findstr /i "LISTENING"
tasklist /fi "PID eq <PID>"
```
