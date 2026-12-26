import nodemailer from "nodemailer";

export function createMailer(env) {
  const user = env.SMTP_USER?.trim() || "";
  const pass = env.SMTP_PASS?.trim() || "";
  const from = env.EMAIL_FROM?.trim() || user;
  const replyTo = env.EMAIL_REPLY_TO?.trim() || "";
  const host = env.SMTP_HOST?.trim() || (user.toLowerCase().endsWith("@gmail.com") ? "smtp.gmail.com" : "");
  const port = Number(env.SMTP_PORT || 465);
  const secure = env.SMTP_SECURE ? env.SMTP_SECURE.trim().toLowerCase() !== "false" : port === 465;

  if (!host || !user || !pass || !from) {
    return {
      configured: false,
      provider: "nodemailer",
      host,
      port,
      from,
      missingPassword: Boolean(host && user && from && !pass),
    };
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  return {
    configured: true,
    provider: "nodemailer",
    host,
    port,
    from,
    async verify() {
      try {
        await transporter.verify();
        return { verified: true, error: null };
      } catch (error) {
        return { verified: false, error: error?.message || "SMTP verification failed." };
      }
    },
    async send({ to, subject, text, html, attachment }) {
      const info = await transporter.sendMail({
        from,
        to,
        ...(replyTo ? { replyTo } : {}),
        subject,
        text,
        ...(html ? { html } : {}),
        headers: {
          "X-Auto-Response-Suppress": "OOF, AutoReply",
        },
        ...(attachment
          ? {
              attachments: [
                {
                  filename: attachment.filename,
                  content: Buffer.from(attachment.content, "base64"),
                  contentType: "application/pdf",
                },
              ],
            }
          : {}),
      });
      return info?.messageId || null;
    },
    close() {
      transporter.close();
    },
  };
}
