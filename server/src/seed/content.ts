/** Demo wording for the seed. Fictional customers at example domains. */
import type { Category } from "../domain/types.js";

export const SUBJECTS: Record<Category, [subject: string, description: string][]> = {
  bug: [
    ["Export to CSV produces an empty file", "Since this morning every export from the Reports page downloads a 0-byte file. Tried Chrome and Firefox."],
    ["Dashboard charts not loading", "The charts on our dashboard spin forever. The rest of the app works."],
    ["Invoice PDF shows the wrong currency", "Our account is in EUR but the latest invoice PDF shows USD amounts."],
    ["App crashes when uploading a large image", "Uploading a PNG over ~8 MB crashes the editor tab every time."],
    ["Search returns results from the wrong workspace", "Searching in workspace A shows documents that belong to workspace B."],
    ["Notifications arrive twice", "Every comment notification email arrives twice, a few seconds apart."],
    ["Date picker shows the wrong week start", "The calendar starts on Sunday even though our locale is set to Monday."],
    ["Mobile app logs out after a few minutes", "On Android the app keeps logging me out, sometimes mid-task."],
  ],
  billing: [
    ["Charged twice for the November invoice", "Our card was charged twice for invoice INV-2291. Please refund the duplicate."],
    ["Need a VAT number on our invoices", "Please add our VAT number to all future invoices; finance can't process them without it."],
    ["Downgrade plan before renewal", "We'd like to move from Business to Team before our renewal date. How does proration work?"],
    ["Refund request for unused seats", "We removed 6 seats mid-cycle. Are we credited for the unused time?"],
    ["Card declined but payment taken", "The checkout said the card was declined, but the bank shows the charge."],
    ["Request annual billing", "We'd like to switch from monthly to annual billing to get the discount."],
  ],
  how_to: [
    ["How do I bulk import contacts?", "We have ~4,000 contacts in a spreadsheet. What format does the importer expect?"],
    ["Set up SSO with Okta", "Is there a step-by-step guide for SAML SSO with Okta?"],
    ["Share a report with an external client", "Can I share a read-only report link with someone outside our company?"],
    ["Change the default timezone for the team", "Everyone's timestamps show UTC. Where do I change the team default?"],
    ["Create a custom field on projects", "We need a 'cost centre' field on every project. Is that possible?"],
    ["Archive old projects without deleting them", "We want to hide finished projects but keep their history."],
  ],
  account: [
    ["Locked out after too many login attempts", "I mistyped my password and now I'm locked out. Can you unlock my account?"],
    ["Transfer account ownership", "Our admin left the company. Please transfer ownership to me."],
    ["2FA codes not accepted", "My authenticator codes are rejected even though the phone time is correct."],
    ["Change the email on my account", "I need to move my login from my old address to my new work email."],
    ["Delete a former employee's account", "Please remove the account of someone who left last month, but keep their documents."],
  ],
  other: [
    ["Feature request: dark mode", "Our team works late and would love a dark theme."],
    ["Is there a status page for outages?", "Yesterday the app was slow for an hour. Where can we check for incidents?"],
    ["Data processing agreement request", "Legal needs a signed DPA before we can roll out to more teams."],
    ["Partnership enquiry", "We build a complementary tool and would like to talk about an integration."],
  ],
};

export const REQUESTERS: [name: string, email: string][] = [
  ["Dana Whitfield", "dana@northwind.example"],
  ["Marco Rossi", "marco.rossi@lumen.example"],
  ["Aisha Khan", "aisha@brightpath.example"],
  ["Tom Becker", "t.becker@kesselwerk.example"],
  ["Priya Nair", "priya@orbitlabs.example"],
  ["Lucas Moreau", "lucas@atelier-m.example"],
  ["Hannah Schultz", "hannah@fjordline.example"],
  ["Kenji Watanabe", "kenji@sakura-dev.example"],
  ["Olivia Grant", "olivia.grant@meridian.example"],
  ["Samuel Okafor", "sam@greenleaf.example"],
  ["Elena Petrova", "elena@tundra.example"],
  ["Diego Alvarez", "diego@costa.example"],
];

export const AGENT_REPLIES = [
  "Thanks for reaching out — I'm looking into this now and will update you shortly.",
  "Thanks for the details. I've reproduced the problem and passed it to the team.",
  "Could you send a screenshot and the approximate time this happened? That will help us narrow it down.",
  "I've applied a fix on our side. Could you try again and let me know if it works?",
  "Here are the steps: Settings → Workspace → Advanced. Let me know if anything is unclear.",
];

export const CUSTOMER_REPLIES = [
  "Here's the screenshot you asked for. It happened around 10am.",
  "Tried again just now and it's still happening, unfortunately.",
  "That worked, thank you!",
  "Thanks — any update on this?",
];

export const INTERNAL_NOTES = [
  "Looks like the same root cause as last week's incident. Checking logs.",
  "Asked engineering in #support-escalations.",
  "Customer is on the Business plan; priority handling applies.",
  "Pulling in a second pair of eyes on this one.",
];
