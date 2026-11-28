import nodemailer from "nodemailer";

export interface Mail { to: string; subject: string; text: string }

/** Sends through SMTP_URL; without it, prints the mail to the server log (dev). */
export async function sendMail(mail: Mail): Promise<void> {
  const url = process.env.SMTP_URL;
  if (!url) {
    console.log(`[mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
    return;
  }
  const transport = nodemailer.createTransport(url);
  await transport.sendMail({ from: process.env.MAIL_FROM ?? "TumbledMTG <noreply@tumbledmtg.com>", ...mail });
}
