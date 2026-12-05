import { NextResponse } from "next/server";
import { Resend } from "resend";
import { d1Execute, newId, nowIso, isD1Configured } from "@/lib/d1/client";

export async function POST(request: Request) {
  const body = await request.json();
  const { name, email, phone, interest, message, propertyId, propertyName, website } = body;

  // Honeypot: real users never fill this hidden field. Pretend success so
  // bots don't learn to adapt.
  if (website) {
    return NextResponse.json({ ok: true });
  }

  if (!name || !email || !message) {
    return NextResponse.json({ error: "Missing required fields." }, { status: 400 });
  }

  // Record the enquiry. If this fails the email below is still attempted,
  // so a database problem never loses the owner a lead.
  let stored = false;
  if (isD1Configured()) {
    try {
      await d1Execute(
        `INSERT INTO contact_submissions
           (id, created_at, name, email, phone, interest, property_id, message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(),
          nowIso(),
          name,
          email,
          phone || null,
          interest || null,
          propertyId || null,
          message,
        ]
      );
      stored = true;
    } catch (dbError) {
      console.error("Could not store contact submission", dbError);
    }
  }

  const ownerEmail = process.env.OWNER_EMAIL;
  const resendKey = process.env.RESEND_API_KEY;

  let emailed = false;
  if (resendKey && ownerEmail) {
    try {
      const resend = new Resend(resendKey);
      await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || "Real Property Estate <onboarding@resend.dev>",
        to: ownerEmail,
        replyTo: email,
        subject: propertyName ? `New enquiry: ${propertyName}` : "New contact form submission",
        text: [
          `Name: ${name}`,
          `Email: ${email}`,
          phone ? `Phone: ${phone}` : null,
          interest ? `Interest: ${interest}` : null,
          propertyName ? `Property: ${propertyName}` : null,
          "",
          message,
        ]
          .filter(Boolean)
          .join("\n"),
      });
      emailed = true;
    } catch (emailErr) {
      console.error("Email send failed:", emailErr);
    }
  }

  // If the enquiry was neither stored nor emailed it is lost, so say so
  // rather than showing the visitor a false confirmation.
  if (!stored && !emailed) {
    console.error("Contact submission could not be recorded or sent", { email });
    return NextResponse.json(
      { error: "We could not send your message. Please email us directly." },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true });
}
