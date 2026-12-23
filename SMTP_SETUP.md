# PymetSharing SMTP & Email Setup

## Configuring SMTP
1. Sign in as a `SUPER_ADMIN` or `SYSTEM_ADMIN` and open `/admin/email-settings`.
2. Enter your SMTP settings (for Gmail App Passwords):
   - **SMTP Host**: `smtp.gmail.com`
   - **SMTP Port**: `587`
   - **SMTP Username**: your Gmail address
   - **App Password**: 16-character Google App Password (stored securely; never returned in API responses)
   - **Sender From Email**: your Gmail address
3. Click **Save SMTP**, then enter a recipient in **Test recipient email** and click **Send Test Email**.
4. Inspect **Recent Email Delivery Logs** (`EmailDeliveryLog`) on the same page to verify `SENT` status or diagnose any `FAILED` delivery error.
