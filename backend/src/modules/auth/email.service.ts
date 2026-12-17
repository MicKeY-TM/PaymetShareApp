import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  async sendVerificationOtp(toEmail: string, fullName: string, otp: string): Promise<boolean> {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT ?? 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM ?? user ?? 'noreply@pymetsharing.local';

    if (!host || !user || !pass) {
      this.logger.log(`[DEV EMAIL OTP] To: ${toEmail} | OTP: ${otp}`);
      return false;
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
      to: toEmail,
      subject: 'PymetSharing — Email Verification OTP',
      text: `Hello ${fullName},\n\nYour PymetSharing verification OTP is: ${otp}\nThis code expires in 15 minutes.\n\nIf you did not request this, please ignore this email.`,
      html: `<p>Hello <strong>${fullName}</strong>,</p><p>Your PymetSharing verification OTP is: <strong style="font-size:20px;letter-spacing:3px;">${otp}</strong></p><p>This code expires in 15 minutes.</p>`,
    });

    return true;
  }

  async sendPasswordResetToken(toEmail: string, fullName: string, resetCode: string): Promise<boolean> {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT ?? 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM ?? user ?? 'noreply@pymetsharing.local';

    if (!host || !user || !pass) {
      this.logger.log(`[DEV PASSWORD RESET] To: ${toEmail} | Code: ${resetCode}`);
      return false;
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
      to: toEmail,
      subject: 'PymetSharing — Password Reset Code',
      text: `Hello ${fullName},\n\nYour password reset code is: ${resetCode}\nThis code expires in 1 hour.\n\nIf you did not request this, please ignore this email.`,
      html: `<p>Hello <strong>${fullName}</strong>,</p><p>Your PymetSharing password reset code is: <strong style="font-size:18px;letter-spacing:2px;">${resetCode}</strong></p><p>This code expires in 1 hour.</p>`,
    });

    return true;
  }
}
