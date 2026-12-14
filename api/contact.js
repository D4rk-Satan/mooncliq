export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let data = req.body;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      data = Object.fromEntries(new URLSearchParams(data));
    }
  }
  data = data || {};

  // Honeypot spam check
  if (data.website) {
    return res.status(200).json({ ok: true });
  }

  const name = (data.name || '').trim();
  const email = (data.email || '').trim();
  const phone = (data.phone || '').trim();
  const country = (data.country || '').trim();
  const service = (data.service || '').trim();
  const currentSystem = (data.current_system || '').trim();
  const message = (data.message || '').trim();
  const page = (data.page || 'website').trim();

  if (!name && !phone && !email) {
    return res.status(400).json({ error: 'Please provide your name, email, or phone number.' });
  }

  const brevoKey = process.env.BREVO_API_KEY;
  const web3Key = process.env.WEB3FORMS_ACCESS_KEY;
  const apiKey = process.env.RESEND_API_KEY;
  if (!brevoKey && !web3Key && !apiKey) {
    console.error('Missing BREVO_API_KEY, WEB3FORMS_ACCESS_KEY, or RESEND_API_KEY');
    return res.status(500).json({ error: 'Email service not configured' });
  }

  const toEmail = process.env.CONTACT_TO_EMAIL || process.env.RESEND_TO_EMAIL || 'hello@mooncliq.com';
  const subjectLine = `New Lead (${service || page}): ${name || phone || email}`;

  const htmlRows = [
    ['Name', name],
    ['Work Email', email],
    ['Phone / WhatsApp', phone],
    ['Country', country],
    ['Service Needed', service],
    ['Currently Using', currentSystem],
    ['Source Page', page],
    ['Message', message],
  ]
    .filter(([, val]) => val)
    .map(
      ([label, val]) =>
        `<tr><td style="padding:8px 12px;border:1px solid #e5e7eb;font-weight:600;color:#1b1446;background:#f9fafb;width:160px">${escapeHtml(label)}</td><td style="padding:8px 12px;border:1px solid #e5e7eb;color:#111827">${escapeHtml(val)}</td></tr>`
    )
    .join('');
  const emailHtml = `<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto">
    <h2 style="color:#1B1446;margin-bottom:16px">New Lead from MoonCliq.com</h2>
    <table style="width:100%;border-collapse:collapse;font-size:14px">${htmlRows}</table>
  </div>`;

  try {
    let response;
    if (brevoKey) {
      const senderEmail = process.env.BREVO_SENDER_EMAIL || toEmail;
      response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'MoonCliq Website', email: senderEmail },
          to: [{ email: toEmail, name: 'MoonCliq Team' }],
          replyTo: email ? { email, name: name || email } : undefined,
          subject: subjectLine,
          htmlContent: emailHtml,
        }),
      });
    } else if (web3Key) {
      response = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          access_key: web3Key,
          subject: subjectLine,
          from_name: 'MoonCliq Website',
          replyto: email || undefined,
          name,
          email,
          phone,
          country,
          service,
          current_system: currentSystem,
          page,
          message,
        }),
      });
    } else {
      const fromEmail = process.env.RESEND_FROM_EMAIL || 'MoonCliq Leads <onboarding@resend.dev>';
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          reply_to: email || undefined,
          subject: subjectLine,
          html: emailHtml,
        }),
      });
    }

    if (!response.ok) {
      const errText = await response.text();
      console.error('Resend API error:', errText);
      return res.status(502).json({ error: 'Failed to send email' });
    }

    const acceptsJson = (req.headers.accept || '').includes('application/json');
    if (acceptsJson) {
      return res.status(200).json({ ok: true });
    }

    // Standard HTML form POST fallback: redirect back with ?submitted=1
    const referer = req.headers.referer || '/contact';
    const redirectUrl = referer.includes('?') ? `${referer}&submitted=1` : `${referer}?submitted=1`;
    res.writeHead(303, { Location: redirectUrl });
    return res.end();
  } catch (err) {
    console.error('Contact handler error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
