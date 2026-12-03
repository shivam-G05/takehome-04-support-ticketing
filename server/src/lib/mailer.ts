/**
 * Sending email. The app only needs "send this text to these people", so this
 * is a one-method interface: Resend's HTTP API in production (no SDK, just
 * fetch), a console logger when no API key is set, and a fake in the tests.
 */
export type Email = { to: string[]; subject: string; text: string };

export type Mailer = { send(email: Email): Promise<void> };

export function resendMailer(apiKey: string, from: string): Mailer {
  return {
    async send({ to, subject, text }) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject, text }),
      });
      if (!res.ok) {
        throw new Error(`Resend refused the email (${res.status}): ${await res.text()}`);
      }
    },
  };
}

/** Used when RESEND_API_KEY is not set: local development, or before email is configured. */
export const consoleMailer: Mailer = {
  async send({ to, subject }) {
    console.log(`[email not configured] would send "${subject}" to ${to.join(", ")}`);
  },
};

/**
 * Demo mode: the seeded users have made-up addresses, and Resend without a
 * verified domain only delivers to the account owner. So every email goes to
 * one inbox instead, saying who it was meant for.
 */
export function redirectingMailer(inner: Mailer, redirectTo: string): Mailer {
  return {
    send: (email) =>
      inner.send({
        to: [redirectTo],
        subject: email.subject,
        text: `(Demo: this email was meant for ${email.to.join(", ")}.)\n\n${email.text}`,
      }),
  };
}
