# Stage 0: the two vendor emails

Status: drafts, written 2026-12-09. **Not sent.** You send them; nothing in Sthyra OS sends email for you.

These are step 9 of Stage 0 in the [roadmap](../plan/04-roadmap.md): "Send the two vendor emails (Poliigon, Chaos). Replies take time, so they go out now." They can go out today. Nothing else in Stage 0 waits on them.

## Why they are needed

[ADR-0009](../adr/0009-outside-sources-through-official-routes-only.md) says Sthyra OS reaches an outside Source only through the vendor's official route. For two Sources we do not know what that route is, or whether one exists for a studio's own tool:

| Source | What we know today | Class until a written answer arrives |
|---|---|---|
| Poliigon | Its help page for Unlimited plans lists "any scripts or bots to automate downloads" as prohibited, and says unusual download volume can restrict downloads for up to 7 days. No public developer documentation was found. | By Hand |
| Chaos Cosmos | No script access inside 3ds Max was found. Chaos announced a Cosmos MCP server in November 2026; whether it works with 3ds Max, and whether our use is permitted, is not stated anywhere we could open. | By Hand |

The Chaos email also carries the V-Ray and Vantage questions that only Chaos can answer (items 4, 5, 8 and 9 under "What could not be confirmed" in the [research](../plan/01-research.md)).

One correction to the research while drafting: it says Poliigon's terms "allow only its Public API". A fresh search on 2026-12-09 did not find a Public API clause or any Poliigon API documentation. So the email asks whether a route exists, and does not claim one does.

## What each answer changes

| If the vendor says | Then |
|---|---|
| Poliigon: yes, through a named route | Poliigon becomes an Account Source: one asset at a time, on your account, with the artist present. A Connector is built in Stage 7. |
| Poliigon: no, or no reply | Poliigon stays By Hand. A person downloads; Sthyra OS files the download through the Holding Folder with a Licence Note. Nothing else in the plan changes. |
| Chaos: Cosmos may be reached through a named route in 3ds Max | Cosmos becomes an Account Source, built in Stage 7. |
| Chaos: no, or no reply | Cosmos stays By Hand: the artist uses the Cosmos browser, and Sthyra OS records what was placed. |
| Chaos: how render-node licences are counted | Fixes the cost line for Pool machines in Stage 8. |
| Chaos: Vantage cannot be driven unattended without the Developer Edition | Confirms the plan as written: Vantage is live review only. Your ShotRunner tool, which renders through `vantage_console.exe`, would then need that edition. |
| Chaos: rendering through `vantage_console.exe` is covered by the standard licence | The research line "Vantage cannot be driven unattended" is corrected, and unattended Vantage renders become possible in Stage 8. |

Either way the Hub shows each Connector as "waiting for a written answer" until you paste the reply's date and substance into the decision record.

## Before you send

Fill in the four things in square brackets. Everything else can go as written.

| Placeholder | What goes there |
|---|---|
| `[your name]` | Your name and role |
| `[account email]` | The email address your account with that vendor is under |
| `[plan]` | Your Poliigon plan, as shown on your account page |
| `[licences]` | What you hold from Chaos, as shown on your account page (for example: V-Ray Collection seats, render nodes) |

Where to send:

- **Poliigon.** Its asset licence help page gives `support@poliigon.com` for uses outside the standard licence (seen in a search result on 2026-12-09; I did not open the page itself). Check the address on [help.poliigon.com](https://help.poliigon.com/en/articles/8749749-asset-use-license) before sending.
- **Chaos.** I found no named contact for licensing questions. Use the request form at [support.chaos.com](https://support.chaos.com), or the reseller you buy your Chaos licences from. A reseller's answer counts only if it quotes Chaos.

Ask for the answer in writing in the same thread. A phone answer does not change a Source's class.

---

## Email 1: Poliigon

**Subject:** May our studio's internal tool download our own Poliigon assets? (account `[account email]`)

Hello,

We are Sthyra, an architectural visualisation studio, and a paying Poliigon customer (`[plan]`, account `[account email]`).

We are building a tool for use inside our own studio only. It helps our artists find and place materials in 3ds Max. It is not a product, it is not offered to anyone outside the studio, and it never redistributes assets.

Your help page for Unlimited plans prohibits scripts or bots that automate downloads, and we intend to respect that. Before we build anything that touches Poliigon, we would like your answer in writing to four questions.

1. **Is there an official route** (an API, or your add-on for 3ds Max if you offer one) through which our own tool may search Poliigon and download an asset, on our own account, one asset at a time, with an artist at the workstation choosing each one? If yes, where is its documentation, and are there limits we should keep to?

2. **If there is no such route,** may our tool file an asset that an artist has downloaded by hand from your site into our studio library on our own drives, with a record of the account, the date and your licence?

3. **Indexing on our own machines.** May we compute search data (thumbnails and look-alike fingerprints) for Poliigon assets we have downloaded, on our own workstations, so artists can find them again? Nothing is uploaded for this.

4. **AI services.** May a preview image of a Poliigon asset be sent to an AI service, for example to describe a material or compare it with a reference photo? If that is not allowed, or allowed only for services that do not train on it, we will switch it off for Poliigon assets.

If the answer to 1 is no, we will keep downloads entirely by hand. We would rather ask than guess.

Thank you,

`[your name]`
Sthyra

---

## Email 2: Chaos

**Subject:** Questions on Cosmos, render-node licences and Vantage for an internal studio tool (account `[account email]`)

Hello,

We are Sthyra, an architectural visualisation studio working in 3ds Max with V-Ray and Vantage. Our licences: `[licences]`, under account `[account email]`.

We are building a tool for use inside our own studio only. It lets an artist ask for changes in an open 3ds Max scene and approves each change before it is made. It is not a product and is not offered outside the studio. We want to stay inside your licence terms, so we would like your answers in writing to the questions below.

**Chaos Cosmos**

1. Is there an official route through which our own tool may search Cosmos and place a Cosmos asset in a 3ds Max scene, on our own account, one asset at a time, with the artist present?
2. You announced a Cosmos MCP server in the November 2026 V-Ray Collection update. Does it work with 3ds Max today? May an internal studio tool use it? Where is its documentation?
3. If neither is permitted, we will leave Cosmos to the artist and the Cosmos browser, and only record what was placed. Please confirm that is acceptable.

**V-Ray**

4. Our tool starts short V-Ray region renders in 3ds Max by script (MAXScript or Python), on a licensed seat, with the artist at the workstation, to show a before and an after. Please confirm this is within the licence.
5. How are render-node licences counted on a machine with more than one GPU: one per machine, or one per GPU? Does the answer differ between V-Ray GPU in 3ds Max and V-Ray Standalone?

**Vantage**

6. Is there a supported way for another program to start the live link from 3ds Max to Vantage, or to open Vantage with a scene?
7. Vantage 3 installs a program called `vantage_console.exe`. May we render through it, unattended, on our standard licence? If not, is the Developer Edition the only supported route, and what does it cost for a studio of our size?
8. You have mentioned an MCP server for Vantage as upcoming. Is there a date, and will it cover unattended rendering?

**AI tools**

9. Do the Enhancer, the Upscaler, the Material Generator, Sky Match or Render Critique have any script or command-line access, now or planned?

Short answers are fine. Where the answer is "not permitted", we will keep that step with the artist.

Thank you,

`[your name]`
Sthyra

---

## When a reply arrives

1. Save the reply's date, the sender's name and role, and the answer to each numbered question in a new file here: `docs/stage-0/vendor-replies.md`. Paste the substance, not the whole thread.
2. Tell me which Source changed class, if any. A Source changes class only after its terms are read again, so I re-read the vendor's current terms on that day and update ADR-0009 with the date.
3. No reply after three weeks: send one reminder in the same thread. No reply after that: the Source stays By Hand, and the plan carries on.

## Sources

- [Poliigon: Unlimited plans](https://help.poliigon.com/en/articles/10003983-unlimited-plans)
- [Poliigon: asset use licence](https://help.poliigon.com/en/articles/8749749-asset-use-license)
- [Poliigon: terms](https://poliigon.com/terms) (listed by the search; not opened in full)
- [Chaos V-Ray Collection update, November 2026 (AEC Magazine)](https://aecmag.com/news/chaos-brings-ai-deeper-into-v-ray-collection/)
- [CG Channel: V-Ray 7.5 for 3ds Max](https://www.cgchannel.com/2026/11/chaos-releases-v-ray-7-5-for-3ds-max-with-new-ai-features/)
- The findings in [the research](../plan/01-research.md), sections 4 and 6.
