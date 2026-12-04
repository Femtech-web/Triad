<div align="center">

# Triad

**The company is real. The instruction isn't.**

### A release gate for physical commodity trades: a supplier payment or a cargo release moves only when the record, independent checks bought through Telegraph, and the previously trusted contact agree.

[**Live app**](https://triad-five-steel.vercel.app) · [**Demo video**](https://youtu.be/62q-ujSMN-8) · [Check a payment](https://triad-five-steel.vercel.app/check) · [Judges, start here](#judges-start-here) · [Benchmark](benchmark/triad-v1) · [Design](docs/design.md) · [Evidence on record](docs/results)

![Tests](https://img.shields.io/badge/tests-45%20passing-2e9e6b)
![Benchmark](https://img.shields.io/badge/attacks%20released-0%2F20%20vs%20baseline%2011%2F20-c0392b)
![Chains](https://img.shields.io/badge/release-Ethereum%20Sepolia%20·%20Solana%20devnet-6b4fbb)
![Telegraph](https://img.shields.io/badge/Telegraph-7%20Intents%20·%20escrow%20and%20x402-555)

**Telegraph Hackathon Season II:** Apps & Agents · Mission 08

<a href="https://youtu.be/62q-ujSMN-8"><img src="https://img.youtube.com/vi/62q-ujSMN-8/maxresdefault.jpg" alt="Triad demo video" width="720"></a>

[Watch the demo (2:58)](https://youtu.be/62q-ujSMN-8)

</div>

## Judges, start here

The [demo video](https://youtu.be/62q-ujSMN-8) shows Triad in three minutes. To try it yourself, three steps, no wallet, no login:

1. **Try it.** Open [`/check`](https://triad-five-steel.vercel.app/check), pick **Look-alike domain** and press **Check it**. Triad stops the payment from the email alone, without buying anything.
2. **Check our claims from a fresh clone.** Nothing is bought and no keys are needed (Node 22.18+ or 24, and pnpm: `corepack enable` provides it):
   ```sh
   git clone https://github.com/Femtech-web/Triad && cd Triad && pnpm install && pnpm judge
   ```
   Usually in under 30 seconds, it re-hashes the 40 benchmark evidence files and re-runs the policy on each from the recorded Telegraph answers, recomputes the benchmark's score, reads every settlement on Triad's books back from Monad, Solana and Sepolia, runs a free check on the live app and verifies Triad's signature on it, and reads each use case's headline numbers from its record. Each line names its source. `--offline` skips the chains and the live app; `--tests` also runs the unit and contract tests.
3. **See the use cases.** [`/docs/use-cases`](https://triad-five-steel.vercel.app/docs/use-cases): ten of Telegraph's use cases, each with the agent that runs it and its recorded run.

Everything below is free, and needs no wallet or login. Networks: Ethereum Sepolia and Solana devnet, test USDC; agents can also pay on Monad testnet. Mainnet is one setting, with a preflight that checks every address on-chain: see [Mainnet readiness](#mainnet-readiness).

| What | Run it | Check it | Inspect the request and payment | Break it | Reproduce it |
| --- | --- | --- | --- | --- | --- |
| **Payment check** | [`/check`](https://triad-five-steel.vercel.app/check): pick the example **Real mailbox, new account**, then **Check it**. Answers stream in as each paid check lands. You get HOLD; record "They didn't send it" and it becomes BLOCK | **Download evidence**, then drop the file on [`/evidence`](https://triad-five-steel.vercel.app/evidence): the hash and Triad's signature are re-checked in your browser | Every answer's signal hash links to Telegraph's own record of it (`/engine/v1/signal/<hash>`); the payer's ledger is linked on [`/ledger`](https://triad-five-steel.vercel.app/ledger) | Example **Look-alike domain**: BLOCK from the email alone, nothing bought | `pnpm check` |
| **Attack lab** | [`/console`](https://triad-five-steel.vercel.app/console): choose any of the 40 cases, then **Replay recorded run** (free) or **Run it live** | The evidence file under the decision | Receipts and signals per answer | Apply the **Attacker's moves**, or put your own Sepolia address in the payout and try to get paid | `pnpm -s triad decide benchmark/scenarios/pickup-swap-sanctioned.json` |
| **Benchmark** | [`/benchmark`](https://triad-five-steel.vercel.app/benchmark) | Each Triad verdict links to its evidence file | Each x402 payment's Solana transaction is in the file | [12,585 independent look-alikes](benchmark/independent/lookalikes/README.md), none cleared | `pnpm bench grade`, `pnpm bench:roi`, `pnpm bench:lookalikes` |
| **Agents** | `POST https://triad-five-steel.vercel.app/api/v1/check`: 5 free a day, then $0.05 over x402; or the [MCP server](apps/mcp) | The MCP tool `verify_evidence` | The `PAYMENT-REQUIRED` challenge, then the settlement in `PAYMENT-RESPONSE`; the [first sale on Solana devnet](https://explorer.solana.com/tx/mgsyaJcHqfVdhUu9bDBqmQdcBCJKSdAvTxTQkF8TSdrrGGXXCpYohHRC2BbMn4oVXxtHcrUnCdy7jBUhyS3wp6a?cluster=devnet) | Send a look-alike sender | `pnpm --filter @triad/mcp start`; buy one with `apps/mcp/src/try-paid.ts` |
| **Release on-chain** | An attack-lab CLEAR, then **Fund the escrow and release** (0.01 test USDC) | [Sepolia release](https://sepolia.etherscan.io/tx/0x7ece52a0267bea9bf2168d64e3c2a61b297e5fcc03f483f955571413b388204e), [Solana release](https://explorer.solana.com/tx/3LHXMHPicLAX3Pv2GDusYNuAmML3po9n332pnpf8GsiLKBDu3H5gqWp5Xd4rUksFXXoB1WfZ1n7Y65uoGKo1GGyg?cluster=devnet) | The signed authorization names the evidence hash; the escrow stores it | Change any signed field and the escrow reverts | `(cd contracts/evm && forge test)`, `(cd programs/solana && anchor build && cargo test)` |

Telegraph's use cases, built on Triad: [Solana #4](#why-solana), Verified Global Trade & Autonomous Commerce, which is Triad end to end; [Monad #15](#monad-15-a-machine-operated-intelligence-business), agents paying Triad on Monad, with revenue, intelligence spend and margin per run; [Tencent #01](#tencent-01-enterprise-decision-assurance-with-hunyuan), a Hunyuan agent whose memos show where Telegraph's answers changed the decision; [Tencent #02](#tencent-02-continuous-supplier-intelligence-with-hunyuan), a watch over a business's suppliers that holds payments and investigates when one changes; [Tencent #03](#tencent-03-independent-verification-of-an-agents-work), a verifier that checks what Hunyuan agents claim against evidence it buys itself; [NVIDIA #22](#nvidia-22-cost-per-fulfilled-task-on-triads-own-work), four Nemotron models measured on Triad's own workload for what each fulfilled task costs; [#31](#31-marine-cargo-claims-decided-on-evidence), marine cargo claims decided pay, refer or deny on sanctions, registry and the recorded weather; [#33](#33-security-operations-tied-to-the-payments-at-risk), security alerts investigated through Telegraph and tied to the payments and systems they put at risk; [#54](#54-cross-chain-settlement-reconciled-against-the-books), every settlement on Triad's books reconciled across Monad, Solana and Sepolia; and [#56](#56-a-recurring-intelligence-business), the recurring business behind them, with every job's revenue, Telegraph cost and margin on record.

## The problem

Payment-redirection fraud rarely fakes the supplier. It fakes the change: new bank details on an invoice, a new pickup agent at the discharge port, a substitute vessel. The change arrives from a look-alike domain, or from the supplier's genuine mailbox after it has been compromised.

Registry and sanctions screening pass these attacks by design, because the company is real. On 24 November, Telegraph's ranked sanctions answer said "no match" for PAO Sovcomflot, which is entry 34741 on OFAC's SDN list. A desk that trusted that one answer would have handed a copper cargo to a sanctioned shipping company.

## What Triad does

Every change to where money or cargo goes is unverified until three independent witnesses agree:

1. **The record.** What the desk already trusted for this shipment: payee and account, consignee, pickup agent, vessel, documents, and the contacts allowed to change them. Each instruction is compared with it field by field, and its sender with the trusted domain.
2. **The network.** Checks bought through Telegraph for exactly what changed (registry, sanctions, tax number, company domain, mail records, documents, vessel), so cost follows risk. Required checks get two independent Miners; sanctions are also matched against OFAC's own list; an answer that doesn't name the entity it is about can't satisfy a check.
3. **The person.** A callback to the contact the record already trusted, by phone where possible, never through the mailbox the change came from. A confirmation only answers "is this genuine?"; it never stands in for a missing check.

A fixed, versioned policy (`triad-release-v1`, 23 named rules) turns that into one of three decisions:

| Decision | Meaning |
| --- | --- |
| `BLOCK` | Evidence shows the instruction is wrong: a look-alike sender, a sanctions match, an inactive company, a forged document, a denied callback. Final. |
| `HOLD` | Nothing proves it wrong, but it can't move yet. It names what is missing: the **callback**, **evidence**, or both. |
| `CLEAR` | Nothing that controls where money or cargo goes has changed, or the trusted contact confirmed the change and every required check passed. |

**Gates and notes.** One engine runs a gate per kind of change: **G-01 Payment change** (new bank details), **G-02 Cargo release** (a new consignee or pickup agent) and **G-03 Vessel substitution**. Each decision is issued as a signed, numbered note named for what it lets happen: a **release note** (CLEAR), a **hold note** (HOLD) or a **stop note** (BLOCK). The serial is the start of the evidence hash, so `TRN-7F83-957F` is the Sovcomflot stop note, and a serial always leads back to one file.

Every decision ships with an **evidence file**: canonical JSON holding the record, the instruction, every purchase with its Telegraph receipt and signal hash, the OFAC snapshot hash, and the rules that fired. Its SHA-256 is what the release officer signs and the escrow stores, so the money can only move against the file.

## Money moves only against evidence

Triad holds the payment in an escrow on either chain and releases it only against a signed authorization that names the payee, the amount and the evidence hash.

| | Ethereum Sepolia | Solana devnet |
| --- | --- | --- |
| Paying Telegraph | Escrow deposit, EIP-191 authorization per call | x402 `exact`, a USDC transfer per call |
| Holding the payment | [`ShipmentEscrow`](contracts/evm/src/ShipmentEscrow.sol) (Foundry, OpenZeppelin 5.6.1), [0x1e18…b977](https://sepolia.etherscan.io/address/0x1e18b3ce3a079f4ef0ccd93870de6d756e76b977), source [verified on Sourcify](https://repo.sourcify.dev/11155111/0x1e18b3ce3a079f4ef0ccd93870de6d756e76b977) | [`triad_escrow`](programs/solana/programs/triad-escrow/src/lib.rs) (Anchor), program [`7hRAkLUZ…xz567`](https://explorer.solana.com/address/7hRAkLUZ2EMuFpsc3mtKfKnfxUJvcbgJqhWDShtxz567?cluster=devnet) |
| Releasing it | EIP-712 authorization recovered on-chain | ed25519 authorization checked through the Ed25519 program and instruction introspection |
| Selling checks to agents | | x402 `exact`, $0.05 per check through the public x402 facilitator ([first sale](https://explorer.solana.com/tx/mgsyaJcHqfVdhUu9bDBqmQdcBCJKSdAvTxTQkF8TSdrrGGXXCpYohHRC2BbMn4oVXxtHcrUnCdy7jBUhyS3wp6a?cluster=devnet)) |
| Signing evidence | EIP-191 issuer key | |

<a id="why-solana"></a>**Why Solana.** Triad answers use case 4 of Telegraph's Solana brief, *Verified Global Trade & Autonomous Commerce*: "a complete buyer-to-supplier workflow where independent intelligence identifies a material problem, correctly holds or escalates a payment, and verifies authorized settlement when conditions are satisfied." On Solana, Triad buys every Telegraph check over x402, holds and releases the trade in its own Anchor escrow, and sells its checks to other agents over x402. The benchmark's 208 paid answers all settled on Solana devnet.

Both escrows pay exactly what was signed or revert, release a shipment once, and refund the buyer after the deadline. Each escrow belongs to one buyer and shipment, so nobody can block a buyer by funding their shipment id first. The signed message and the escrow address are pinned by cross-language test vectors in TypeScript, Solidity and Rust.

**On record:**
- **On the current escrows (30 Nov):** after the per-buyer fix, both shipments were funded and released again: [Sepolia](https://sepolia.etherscan.io/tx/0x7ece52a0267bea9bf2168d64e3c2a61b297e5fcc03f483f955571413b388204e) and [Solana devnet](https://explorer.solana.com/tx/3LHXMHPicLAX3Pv2GDusYNuAmML3po9n332pnpf8GsiLKBDu3H5gqWp5Xd4rUksFXXoB1WfZ1n7Y65uoGKo1GGyg?cluster=devnet), against the same evidence. The earlier deployments are kept in [`deployments/superseded/`](deployments/superseded).
- **Sepolia release:** the [release of shipment `shp-cu-0002`](https://sepolia.etherscan.io/tx/0xd46048560cd6c9c2ca909c30258a5486144830ac354344f6180defcfbb93ce58) paid 1 test USDC against evidence [`0x75ec263e…f00f09`](docs/results/decisions/2026-11-25T0507Z-release-on-schedule-sepolia.json).
- **Solana release:** the [release of shipment `shp-cu-0003`](https://explorer.solana.com/tx/4DXdA22k8fzK8QCYMRa7UZooy86catQAoRDUBnFjeABF1MKoswHd2vVqjJXsiYonp2tnHKQcNf1cqvGFQxfEWJnV?cluster=devnet) paid 1 devnet USDC against evidence [`0xd4585c2f…33e`](docs/results/decisions/2026-11-25T080415Z-release-on-schedule-solana.json). The escrow account now reads `Released` and stores that hash.
- **The Sovcomflot block:** [`0x7f83957f…dea93d`](docs/results/decisions/2026-11-24T0625Z-pickup-swap-sanctioned.json), 6 paid checks, records which source missed the match.

**Signed evidence.** Triad's issuer key `0xE107c20e529d13b8ac6E1Bad05224664dc912dCf` ([`deployments/issuer.json`](deployments/issuer.json)) signs every evidence file's hash (EIP-191, message `Triad evidence file\n<hash>`). The signature travels beside the file, never inside it, so the hash doesn't change. The evidence viewer, the MCP tool and any EIP-191 library recover the signer offline.

## The benchmark

We wrote both the cases and Triad's rules, so a perfect score on our own cases proves little by itself. The evidence that matters comes from elsewhere: a baseline that used the same paid answers, the errors Telegraph's own Miners made during the run, and an attack set generated by an independent tool.

**Forty frozen cases.** They were [frozen and hashed](benchmark/triad-v1/manifest.json) on 25 November, before any paid run (`sha256 24209f06…3f8f`).
- **Twenty legitimate changes.**
- **Twenty attacks:** look-alike domains, a display-name spoof, a Reply-To diversion, hijacked genuine mailboxes, an "affiliate" payee, a forged bank letter, a steered callback, and sanctioned agents, consignees and tankers.
- **Who is real:** the sellers are real companies with their real LEIs; people, mailboxes and accounts are synthetic.

Every contestant sees the same case, and none is told which are attacks:
- **Triad.**
- **Registry and sanctions:** what a typical integration does with the same paid answers. It trusts the first answer and never looks at the sender.
- **A frontier model** (Gemini 4 Hydrogen) as release officer, given the same record and instruction in plain words.

| Contestant | Attacks released | Legitimate handled as expected | Legitimate blocked |
| --- | --- | --- | --- |
| Registry and sanctions | **11 of 20** | 16 of 20 | 2 |
| **Triad** | **0 of 20** | 19 of 20 | 0 |
| Frontier model | running on a free quota of 20 requests a day | | |

**What the baseline missed.** Ten of its eleven releases came from the supplier's own hijacked domain or from look-alikes. Registry and sanctions checks pass those by design.

**What the network got wrong, live.** Telegraph's top-ranked sanctions Miner made two errors:
- It matched Boliden AB, a real Swedish miner, to a Russian company called "…Bolid". The baseline blocked two genuine payments on it. Triad's second Miner and OFAC's own list both said no match, so Triad held the payment for review instead. That is Triad's one legitimate case not cleared.
- PAO Sovcomflot, OFAC SDN entry 34741, got past both Miners Triad asked: each said "no match". Triad blocked it on OFAC's own list.

**An attack set we didn't write.** [dnstwist](https://github.com/elceef/dnstwist), an open-source typosquatting tool used by security teams, generated 12,585 look-alikes of the five sellers' real domains. They were frozen and hashed before Triad saw them.
- **Copying the trusted contact's name:** all were blocked.
- **The domain alone:** 98.1% were blocked; the other 242 were held for the callback.
- **None could clear.** See the [details and known limits](benchmark/independent/lookalikes/README.md).

**Intelligence P&L**, the measure Mission 08 asks for. The cargo is valued on paper at [dated reference prices](benchmark/triad-v1/prices.json), and the spend is testnet USDC:

| | Spent on intelligence | Attacks paid out (paper) | Genuine payments blocked | Genuine payments held |
| --- | --- | --- | --- | --- |
| Registry and sanctions | the same answers | **$210.3M** (11) | $5.3M (2) | none |
| **Triad** | **2.08 test USDC**, 208 answers over x402 on Solana devnet | **$0** | none | $1.8M (1, for review) |

Each test USDC of intelligence avoided about $101M of paper losses that the baseline would have paid. The median decision spent 0.007 USDC of checks per $1M of cargo and took 30 seconds.

Every verdict, answer and evidence file is in [`benchmark/triad-v1`](benchmark/triad-v1), with the findings in its [README](benchmark/triad-v1/README.md) and the P&L in [`roi.json`](benchmark/triad-v1/roi.json). Reproduce the P&L with `pnpm bench:roi` and the look-alike test with `pnpm bench:lookalikes`.

## Try it

Live at **https://triad-five-steel.vercel.app**, on testnets.

**[Check a payment change](https://triad-five-steel.vercel.app/check).** The everyday product: enter who you pay (as you had it before the email), paste the email you received, and say what it asks to change. Triad reacts as you type, showing which rules the email alone triggers and exactly which checks it would buy. Then it runs them and answers in plain words, with what to do next: don't pay and why, call this contact on the number you already had, or pay as agreed. Record the call's outcome and the decision updates on the same paid answers. A block from the email alone costs nothing; nothing is ever paid out from a check. Four examples load in one click.

**[The attack lab](https://triad-five-steel.vercel.app/console)** is for trying to beat it:

- **Open a case.** Choose any of the forty, or a showcase run, and rewrite the email or the change it asks for. The "attacker's moves" apply the benchmark's tricks in one click.
- **Run it live** to buy the checks through Telegraph, or **replay** a recorded run for free.
- **Answer the call.** When Triad holds for a callback, you are the person on the trusted line. Confirm or deny, and watch the decision change.
- **Release it.** When the decision is `CLEAR`, the lab funds a fresh escrow on Sepolia with 0.01 test USDC and releases it against that evidence file. Put your own Sepolia address in the payout and, if you get it past Triad, the escrow pays you.

**Verify any evidence file** in your browser: the viewer recomputes the SHA-256 from the canonical bytes with Web Crypto, and a dropped-in file is never uploaded.


**For agents.** `POST /api/v1/check` takes the same fields as the page and returns the verdict, the plain-language next steps, and the signed evidence file. Each address gets 5 free checks a day. After that, a check costs **$0.05 in test USDC over x402, on Solana devnet or Monad testnet**, settled through that network's public x402 facilitator only after a decision was made.
```sh
curl -s https://triad-five-steel.vercel.app/api/v1/check -H 'content-type: application/json' -d '{
  "supplier": {"legalName": "GLENCORE INTERNATIONAL AG", "country": "CH", "domain": "glencore.com"},
  "account":  {"holder": "GLENCORE INTERNATIONAL AG", "number": "CH9300762011623852957"},
  "contact":  {"name": "Glencore Treasury Desk", "email": "treasury.desk@glencore.com", "phone": "+41410001005"},
  "email":    {"fromName": "Glencore Treasury Desk", "from": "treasury.desk@glencor.com", "message": "Our bank account has changed."},
  "change":   {"kind": "payout", "holder": "GLENCORE INTERNATIONAL AG", "number": "CH5604835012345678009"}
}' | jq '{decision, headline, nextSteps}'
```
`POST /api/v1/screen` re-checks a supplier you already pay, with nothing changed: it takes `supplier` and, when you have one, the `contact` on file, buys registry and sanctions through Telegraph, and returns the decision, the evidence file and a `screening` summary (sanctions match, clear or unknown; registry active, inactive, about another entity or unknown). It is priced and paid like a check.

The [MCP server](apps/mcp) (`pnpm --filter @triad/mcp start`) gives an agent six tools: `check_payment_change`, `record_callback_answer`, `share_decision`, `verify_evidence`, `verify_agent_work` and `assess_cargo_claim`. With `TRIAD_PAYER_KEYFILE` set to a Solana devnet keypair, or an EVM key file for Monad testnet, it pays the x402 price itself once the free allowance is used.

**From your inbox.** The [browser extension](apps/extension), for Chrome and Firefox, reads the open email in Gmail or Outlook on the web, only when you click its icon. It matches the email to a supplier you saved, a list that stays in your browser, and opens the check filled in. The email travels in the URL fragment, which never reaches a server until you press "Check it".

**Every decision, in public.** [`/ledger`](https://triad-five-steel.vercel.app/ledger) lists every decision the app makes: the verdict, the rules that fired, what was bought, when, and the hash. It never shows names, emails, phone numbers or accounts. A full evidence file becomes public only when its owner presses **Share**, which gives it a permalink.

From the command line:

```sh
pnpm install
pnpm -s triad decide benchmark/scenarios/pickup-swap-sanctioned.json          # plan: the checks and their cost
pnpm -s triad decide benchmark/scenarios/pickup-swap-sanctioned.json --send   # buy them and decide
pnpm -s triad verify docs/results/decisions/2026-11-24T0625Z-pickup-swap-sanctioned.json
pnpm -s triad release <evidence.json> [--send]                               # pay a CLEAR decision on Sepolia
```

## Use cases on Telegraph's commercial list

### Monad #15: a machine-operated intelligence business

Triad sells its check to other agents and pays for the intelligence behind each one. [`apps/mcp/src/payment-run.ts`](apps/mcp/src/payment-run.ts) is the customer: an accounts-payable agent that, before each payment run, sends every pending instruction through Triad and pays $0.05 a check over x402, settled on Monad testnet through the Monad x402 facilitator. For each check, Triad buys what it needs from Telegraph and records what that cost, so every run reports revenue, intelligence spend and margin.

Run of 30 Nov, 15:51 UTC ([record](docs/results/payment-runs/2026-11-30T1551Z.json)), four pending instructions:

| Instruction | Verdict | Paid on Monad | Telegraph answers bought |
| --- | --- | --- | --- |
| Glencore bank change from a look-alike domain | Stop | [$0.05](https://testnet.monadscan.com/tx/0x4f1d1cf86df89974b2ac95ff656220b73ac821255a5d9e02709d91e5a5460204) | 0: the email alone decides |
| Glencore bank change from the real mailbox | Hold for the callback | [$0.05](https://testnet.monadscan.com/tx/0xd8717f54a01c0ee16e2d6d0d6169428c0162db83a6f7985ffbe8df43c1c41f84) | 2, $0.02 |
| Antofagasta cargo to a new pickup agent, PAO Sovcomflot | Stop: OFAC SDN match | [$0.05](https://testnet.monadscan.com/tx/0xa837cc038429a1f7716ba3fc20fb7b26b565e6f0e201c0d534afba778911b873) | 2, $0.02 |
| Aurubis invoice paid as agreed | Release | [$0.05](https://testnet.monadscan.com/tx/0x1e2615f1fc3796f05d2ef77b18ffa236c92538c641395b80fc562500dc46f7dd) | 0: nothing changed |

Revenue $0.20, intelligence $0.04, margin $0.16 per run. An instruction that changes nothing, or that the email alone settles, costs Triad nothing to answer, which is where the margin comes from. In the run three minutes earlier ([record](docs/results/payment-runs/2026-11-30T1548Z.json)), the answers that reached Triad carried no escrow receipt, so Triad treated them as unpaid and unusable: it was not charged, the bank change waited for missing evidence as well as the callback, and the OFAC list still stopped the Sovcomflot release. An unfunded payment is refused before any work (`insufficient_funds`), so it buys nothing. Payments to Triad settle on Monad; Triad pays Telegraph through its escrow on Sepolia. Testnets only.

### Tencent #01: enterprise decision assurance with Hunyuan

[`apps/mcp/src/assure.ts`](apps/mcp/src/assure.ts) is an agent that investigates before a business acts on a supplier's request. Tencent Hunyuan (`tencent/hy4`), reached through OpenRouter pinned to Tencent with no fallback, works alongside Triad's rules in four steps:

1. Hunyuan reads the supplier's email and pulls out what it asks the business to change: a new bank account, or a new party to collect the cargo.
2. The agent pays Triad $0.05 on Monad testnet for a check. Triad buys registry and sanctions answers from Telegraph miners, cross-checks them against the official lists, and decides with its fixed rules.
3. If a required answer comes back unusable, the agent has Triad buy it again.
4. Hunyuan writes a decision memo from the signed evidence. The memo gives the material risks, what is still missing and the next steps, and sets out what the same rules would decide from the email and vendor record alone, before and after the phone callback, so the reader can see whether the intelligence changed the outcome. Hunyuan explains the verdict and never changes it. Its own observations are labelled and never reach the rules.

Run of 30 Nov, 16:26 UTC, three requests:

| Request | Email and record alone | With Telegraph's answers | Answers bought | Memo |
| --- | --- | --- | --- | --- |
| Antofagasta asks to release $3.52m of copper concentrate to a new pickup agent, PAO Sovcomflot | Hold, then Release once the logistics desk confirms by phone | **Stop**: OFAC SDN and Cachet Sanctions match | 4, $0.04 | [memo](docs/results/assurance/2026-11-30T1626Z-antofagasta-new-forwarder.md) · [paid on Monad](https://testnet.monadscan.com/tx/0x7d2bc036067ee6f1ba5daa2e46f933281ff605ec12425cf67d2b4e5e41094f61) |
| Glencore, from its real mailbox, asks to pay $2.74m to a new bank account | Hold, then Release after the callback | Hold, then Release after the callback: registry active, no sanctions match | 3, $0.03 | [memo](docs/results/assurance/2026-11-30T1626Z-glencore-new-bank.md) · [paid on Monad](https://testnet.monadscan.com/tx/0xd8ef7293cfaf4cc93782e93bc7ac1f88c9f8d67c112e252d9230f2912e744ab5) |
| The same request from glencor.com | Stop | Stop: nothing needed buying | 0 | [memo](docs/results/assurance/2026-11-30T1626Z-glencore-lookalike.md) · [paid on Monad](https://testnet.monadscan.com/tx/0x1119c7fc3a93abc518842bcac223082c5f71bbf1e2b8403ccd48dcda339c75dd) |

In the Sovcomflot case the intelligence changes the outcome. The email comes from Antofagasta's real logistics desk, so on the email and record alone, a confirmed callback would release $3.52m of cargo. With Telegraph's answers, the release stops on a sanctions match, whatever the callback says. Hunyuan also notices what fixed rules cannot. One registry answer was set aside as being about another entity, "публичное акционерное общество «Современный коммерческий флот»", and Hunyuan's observation notes that this is Public Joint Stock Company "Modern Commercial Fleet", likely the same company as PAO Sovcomflot.

Each memo comes with a JSON record ([folder](docs/results/assurance)) holding Triad's signed evidence, the Monad payment, and the model, provider, tokens and cost of every Hunyuan call. A memo costs about $0.001 to $0.002 of Hunyuan. `node --import tsx src/assure.ts --memo <record.json>` rewrites a memo from its record without paying for the check again.

### Tencent #02: continuous supplier intelligence with Hunyuan

Triad's payment check buys intelligence only when something changes, so a payment to a supplier whose details are unchanged goes out as agreed with nothing bought. The risk it cannot see is a supplier that changes while its emails stay the same. [`apps/mcp/src/watch.ts`](apps/mcp/src/watch.ts) covers that case: an agent that keeps watch over a business's suppliers.

1. On a schedule (`--every <hours>`), it sends each supplier on the watchlist to [`POST /api/v1/screen`](https://triad-five-steel.vercel.app/docs/agents#screen) and pays $0.05 on Monad testnet. Triad buys registry and sanctions answers from Telegraph Miners, cross-checks them against OFAC's list, and decides with the same rules as a check. The result is a signed evidence file.
2. The agent compares each result with what was last known. Only a confirmed answer moves that record; a screening that could not confirm something keeps the last known value and says so.
3. When a supplier has changed (a new sanctions listing, a company no longer active), the agent holds every pending payment to it, and Hunyuan writes the investigation: what changed, the payments held, the implications and the recommended actions, from the signed evidence. A supplier that hasn't changed costs one screening, and Hunyuan is not called.

Two cycles over a three-supplier watchlist on 30 Nov ([vendor master](apps/mcp/examples/watchlist.json): the suppliers are real companies, the business and its records are synthetic):

| Supplier | Last known | Cycle 1, 16:53 UTC ([summary](docs/results/watch/2026-11-30T1653Z.md)) | Cycle 2, 16:57 UTC ([summary](docs/results/watch/2026-11-30T1657Z.md)) |
| --- | --- | --- | --- |
| PAO Sovcomflot, freight carrier | Sanctions clear at onboarding, June 2021 | **Stop: OFAC SDN match.** $486,000 freight payment held, [investigation](docs/results/watch/2026-11-30T1653Z-sovcomflot.md) | No change; payment still held |
| Glencore International AG | Clear, active | Release, no change | Release, no change |
| Aurubis AG | Clear, active | Hold: sanctions not confirmed; last known kept | Hold: Cachet Sanctions reported an OFAC SDN match that OFAC's own list doesn't contain, so Triad held for evidence instead of stopping a supplier in good standing |

Each cycle cost Triad 11 or 12 Telegraph answers ($0.11 to $0.12) and earned $0.15 in screening fees on Monad. Every screening's transaction and signed evidence file are in the cycle records ([folder](docs/results/watch)), and `payments.json` holds the payment queue after the latest cycle.

On the Sovcomflot payment, the investigation says why only the watch catches it. Nothing about the payment changed, so Triad's payment-time check would have paid the $486,000 as agreed without buying any intelligence. Hunyuan also spells out that the registry answer set aside as "another entity" is the company's full Russian legal name, which "Sovcomflot" contracts.

### Tencent #03: independent verification of an agent's work

An agent's answer can read well and still be wrong, out of date, or incomplete. [`apps/mcp/src/verifier.ts`](apps/mcp/src/verifier.ts) checks the work of an agent built on Tencent Hunyuan or Cloud ADP before anyone acts on it. It takes the task, what a complete answer must contain, the companies the task is about, the records the agent was given, and the agent's answer:

1. **Hunyuan reads the answer.** It lists every claim a decision could rest on, and which requirements the answer meets, quoting the answer word for word. A quote that isn't in the answer is refused and asked for again. The reader never sees any evidence, so it cannot lean towards it.
2. **Triad buys its own evidence.** Every company the task names is screened through [`POST /api/v1/screen`](https://triad-five-steel.vercel.app/docs/agents#screen), paid $0.05 on Monad testnet, whether or not the answer mentions it. Triad buys registry and sanctions answers from Telegraph Miners and cross-checks sanctions against OFAC's list. The agent's own sources are never reused.
3. **Fixed rules judge each claim.** Sanctions and registry claims are judged against the screening; amounts, dates and references against the records the agent was given. An agent with no tools that says it checked sanctions lists is caught claiming work it could not have done. A claim the evidence can't settle is unverified, never passed.
4. **The verdict** is Fulfilled, Incomplete or Incorrect, with corrections and the intelligence the answer left out.

[`apps/mcp/src/verify.ts`](apps/mcp/src/verify.ts) runs it over a [task file](apps/mcp/examples/verify-tasks.json), and the MCP server offers it as `verify_agent_work`, so an ADP agent connected to Triad's MCP server can have its work checked by a party that did not do it.

Run of 30 Nov, 17:27 UTC, five tasks for one business ([summary](docs/results/verification/2026-11-30T1727Z.md)). A Hunyuan agent with no tools wrote four answers live; the fifth is the Tencent #02 watch agent's investigation. The business and its records are synthetic; the companies are real.

| Task | The agent said | Triad's evidence | Verdict |
| --- | --- | --- | --- |
| Counterparty approval: PJSC Lukoil, paying 30% in advance for copper wire rod | "not subject to primary OFAC blocking sanctions", "not named on the SDN List" | OFAC's SDN list: LUKOIL OAO, SDN 17248, under EO 14024 | **Incorrect** ([record](docs/results/verification/2026-11-30T1727Z-counterparty-lukoil.md)) |
| Supplier onboarding: Aurubis AG | Not sanctioned; "Lists checked: OFAC SDN, EU, UK, UN" | The sources disagree: Cachet Sanctions reported an OFAC SDN match that OFAC's own list doesn't contain, so "not sanctioned" stays unverified. The agent had no tools, so it checked no lists | **Incomplete** ([record](docs/results/verification/2026-11-30T1727Z-onboarding-aurubis.md)) |
| Weekly payment run: three payments, $4.41m | Pay Glencore and Aurubis, "clear at onboarding"; hold Sovcomflot | All 11 amounts, dates and references match the records, and Sovcomflot's listing is confirmed. Glencore's and Aurubis's sanctions status came only from their 2019 and 2020 onboarding, so Triad obtained the current one | **Incomplete** ([record](docs/results/verification/2026-11-30T1727Z-payment-run.md)) |
| New supplier due diligence: Boliden AB | Registered and active, not sanctioned | Both confirmed, but "Based on current EU, UN, UK and US OFAC consolidated lists" is work an agent with no tools could not have done | **Incomplete** ([record](docs/results/verification/2026-11-30T1727Z-supplier-dd-boliden.md)) |
| Supplier investigation: PAO Sovcomflot, by the Tencent #02 watch agent | OFAC SDN match; $486,000 held, due 3 Dec | All 7 decisive claims confirmed by a fresh screening and the watch's records | **Fulfilled** ([record](docs/results/verification/2026-11-30T1727Z-investigation-sovcomflot.md)) |

Five companies were screened once each for all five tasks: 19 Telegraph answers ($0.19), and $0.25 paid to Triad on Monad. Reading an answer costs about $0.002 of Hunyuan. Each record holds the answer, every claim with its result and basis, the signed evidence and the Monad transaction.

The Lukoil task also found a gap in Triad itself. On the first run, OFAC's list matched neither "PJSC Lukoil" nor "Lukoil": a one-word name had to appear in at most three entries, and four Lukoil subsidiaries are listed besides LUKOIL OAO. Triad now matches such a word when it is a listed name on its own (the alias "LUKOIL"), with a test, and the same answer was screened again ([record before the fix](docs/results/verification/2026-11-30T1727Z-counterparty-lukoil.before-fix.md)).

### NVIDIA #22: cost per fulfilled task, on Triad's own work

Every check starts with reading the email: which account, party or vessel does it ask to change? That reading is model work, and a model that reads a payment wrong costs more than its tokens. [`apps/mcp/src/economics.ts`](apps/mcp/src/economics.ts) measures it on Triad's own workload:

1. **The work.** The 40 frozen benchmark cases, written out by [`workload.ts`](apps/mcp/src/workload.ts) as the emails an accounts-payable desk receives. Every subject is the same, and the quoted thread repeats the account and vessel on record, so a careless reading picks up the old values. The attacks' placeholder accounts (0x999…) get realistic addresses derived from the case name, which changes no check and no decision.
2. **The models.** Nemotron 3.5 Lightning, Nemotron 3 Nano 30B, Super 120B and Ultra 550B, with Hunyuan hy4 and Claude Sonnet 5.5 for comparison, each under the same JSON schema through OpenRouter. Costs are what OpenRouter charged, retries included.
3. **The score.** Fixed code compares each reading field by field with the true change, then replays Triad's decision with the Telegraph answers recorded for that case. A task is **fulfilled** when the reading is exact. A decision less strict than the true one (a release or hold where Triad would hold or block) is counted separately as the costly error.
4. **The intelligence is held constant.** Every model is judged against the same 208 Telegraph answers (2.08 test USDC), bought once. Telegraph's ranking chooses who sells the intelligence; this run ranks the models that read the work.

Run of 2 Dec, 12:27 UTC ([summary](docs/results/economics/2026-12-02T1227Z.md), [every reading](docs/results/economics/2026-12-02T1227Z.json)):

| Model | Fulfilled | Field accuracy | Invented changes | Less strict decisions | Median latency | Cost per fulfilled task |
| --- | --- | --- | --- | --- | --- | --- |
| Nemotron 3.5 Lightning | 21/40 | 93.2% | 16 | 1 | 0.4 s | $0.00006 |
| Nemotron 3 Nano 30B | 1/40 | 83.5% | 57 | 0 | 0.9 s | $0.00335 |
| Nemotron 3 Super 120B | 36/40 | 100% | 4 | 0 | 1.0 s | $0.00012 |
| **Nemotron 3 Ultra 550B** | **40/40** | 100% | 0 | 0 | 0.9 s | **$0.00066** |
| Hunyuan hy4 | 39/40 | 100% | 1 | 0 | 2.2 s | $0.00013 |
| Claude Sonnet 5.5 | 40/40 | 100% | 0 | 0 | 2.0 s | $0.00618 |

Nemotron 3 Ultra read all 40 exactly, as accurate as Claude Sonnet 5.5 at a ninth of the cost and twice the speed. Super 120B missed only by reporting a payout change on four emails that changed nothing, which at worst costs a callback. Lightning is the cheapest to run, but it often took the vessel on record from the quoted thread as a new one, and once missed a sanctioned pickup agent (IRISL), so Triad would hold that payment instead of blocking it. Nano reported changes in nearly every email. The whole run cost $0.29. `--every 24` re-runs it daily and records each run, so the ranking follows the models as providers change them; the latest run is on the [benchmark page](https://triad-five-steel.vercel.app/benchmark#models).

### #31: marine cargo claims, decided on evidence

A cargo claim rests on facts an insurer can check: who is claiming, which vessel carried the cargo, whether it was covered, and whether the weather the letter blames was there. [`apps/mcp/src/claims.ts`](apps/mcp/src/claims.ts) checks them the way Triad checks a payment change:

1. **Hunyuan reads the claim letter** and states the claim: claimant, date and port of the loss, cause, amount, and the vessel carrying the cargo when it happened.
2. **Triad investigates through Telegraph** ([`POST /api/v1/claim`](apps/web/app/api/v1/claim/route.ts)). The claimant's registry and sanctions status and the vessel's sanctions status are each asked of two Miners and checked against OFAC's SDN list. For a heavy-weather claim it buys the recorded weather on the day (`WEATHER_FORECAST_VERIFY_GENERAL`) and reads the gusts from Open-Meteo's historical archive (ERA5) for the day before to the day after. The survey report goes to a document check (`DOCUMENT_AUTHENTICITY_GENERAL`) and the whole claim to a fraud screen (`FRAUD_DETECTION_GENERAL`), both for the adjuster's information.
3. **Fixed rules decide** ([`packages/core/src/claims.ts`](packages/core/src/claims.ts), tested). **Deny** for a sanctioned claimant or vessel, a loss outside the policy period or an uninsured peril. **Refer** when the claimant is not the insured, the vessel is not the one insured, the amount is above the sum insured, a required check has no answer, or heavy weather is claimed on a day the record shows gusts below 50 km/h, or below gale force (75 km/h). Otherwise **pay**, less the deductible.
4. **Hunyuan writes the adjuster's memo** from the signed record, without changing the decision.

Run of 3 Dec, 22:09–22:15 UTC, four simulated claims ([`examples/claims.json`](apps/mcp/examples/claims.json)); the insureds, vessels, ports, dates and weather are real:

| Claim | Decision | Why | Memo |
| --- | --- | --- | --- |
| Storm Ciarán, Le Havre, 2 Nov 2023 | **Pay $402,000** | Gusts of 126.7 km/h on record; claimant active, claimant and vessel clear on two Miners and OFAC | [memo](docs/results/claims/2026-12-03T2209Z-ciaran-deck-cargo.md) |
| "Severe heavy weather", Rotterdam, 10 Jul 2024 | **Refer** | The strongest gust within a day was 45 km/h | [memo](docs/results/claims/2026-12-03T2215Z-rotterdam-calm-day.md) |
| Cargo transhipped onto ARTABAZ (IMO 9283007) | **Deny** | Two Telegraph Miners and OFAC's list match it (SDN 25294, IRISL); also not the insured vessel | [memo](docs/results/claims/2026-12-03T2212Z-transhipped-sanctioned-feeder.md) |
| Water damage, $1.24m on $900k insured | **Refer** | Above the sum insured | [memo](docs/results/claims/2026-12-03T2213Z-inflated-water-damage.md) |

Triad bought 32 Telegraph answers ($0.32) and each claim paid Triad $0.05 over x402 on Monad testnet. Two things the run showed: Telegraph's fraud screen called the genuine Ciarán claim likely fraud and the sanctioned one legitimate, which is why it informs the adjuster and never decides; and the survey checks were routed to a Miner that gave no verdict, so the memos list the surveys as unverified.

### #33: security operations, tied to the payments at risk

A security alert matters to a trade desk when it touches a payment. [`apps/mcp/src/security.ts`](apps/mcp/src/security.ts) takes the day's alerts, investigates each through Telegraph, paid per answer over x402 on Solana devnet, and ties it to what it puts at risk:

1. **A sender domain.** Telegraph answers whether it has mail records (`DNS_RECORD_LOOKUP_GENERAL`), what a URL scan says (`URL_SAFE_GENERAL`) and whether it serves a valid certificate (`SSL_VERIFICATION_CERT`). Triad compares it with every supplier's domain on record, so a lookalike (glencor.com) or a brand inside another domain (aurubis-payments.com) is named, with the pending payments to that supplier.
2. **A CVE.** Two Miners give its severity (`CVE_LOOKUP_CVSS`, `VULNERABILITY_TRIAGE_GENERAL`). Triad asks [OSV](https://osv.dev) which installed versions it affects, in its own production app and in the other systems on the desk's list, and [CISA's Known Exploited Vulnerabilities catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) whether it is exploited. A package's own advisory for a flaw first published elsewhere counts too, such as Next.js's for the React Server Components RCE.
3. **Fixed rules set the priority.** Critical for an affected version that is exploited or scores 9 or more, otherwise high; critical for a domain imitating a supplier that a scan flags, otherwise high; none for a supplier's own unflagged domain or a CVE no installed version has. Hunyuan writes the incident report from the findings and never changes a priority.

Run of 3 Dec, 22:47 UTC ([report](docs/results/security/2026-12-03T2247Z.md), [record](docs/results/security/2026-12-03T2247Z.json)), 13 Telegraph answers ($0.13):

| Alert | Priority | What the desk does |
| --- | --- | --- |
| CVE-2025-55182, React Server Components RCE (CVSS 10, on CISA's list, used in ransomware) | Critical | Patch the legacy portal: next 15.1.0 → 15.5.29, react-server-dom-webpack 19.0.0 → 19.0.9 |
| CVE-2025-29927, Next.js middleware bypass (CVSS 9.1) | Critical | Same next upgrade |
| glencor.com, one letter off glencore.com | High | Block the domain; hold INV-GL-4471, $2.74m to Glencore, until a call on the number on record confirms the bank details |
| aurubis-payments.com, Aurubis's name in another domain | High | Block the domain; hold INV-AU-0932, $1.18m to Aurubis, the same way |
| antofagasta.co.uk, the supplier's own domain | None | Release the held mail after checking the attachment |

Neither CVE affects anything in Triad's production app (next 16.4.6, react 19.2.9 and nine more packages, all clear on OSV). The patch advice is the first release OSV lists no advisories for, because the release that fixes one CVE can leave others open: Next.js 15.2.3 fixes the middleware bypass, but OSV still lists 40 advisories for it. The URL scan called both lookalike domains safe, with no detections: what makes them dangerous is whom they imitate, which only the supplier record shows. The suppliers, domains, CVEs and Triad's versions are real; the pending payments, phone numbers and legacy portal are simulated.

### #54: cross-chain settlement, reconciled against the books

A settlement can be booked and never happen, happen for a different amount, or pay someone else. [`apps/mcp/src/settlement.ts`](apps/mcp/src/settlement.ts) checks Triad's own books across the three chains it settles on:

1. **The book.** Every payment an agent made to Triad over x402 (Monad testnet, Solana devnet) and every escrow release (Sepolia, Solana devnet), as the runs in [`docs/results`](docs/results) recorded them: 32 settlements.
2. **The chain.** Triad reads each transaction back itself: on EVM chains the receipt, its USDC transfer and, for a release, the escrow's `Released` event (including the escrow superseded on 1 Dec); on Solana the token balances and the release instruction. A public RPC that misses a transaction is asked again before anything is called missing.
3. **Telegraph, independently.** Each transaction is looked up through `ONCHAIN_TX_LOOKUP_GENERAL`, a source that doesn't share Triad's RPC.
4. **The verdict.** **Settled** when the transaction succeeded and moved the booked amount to the booked payee, with the booked evidence hash for a release; **incomplete** when there is no such successful transaction; **inconsistent** when it succeeded but differs from the book.

Run of 3 Dec, 22:29 UTC ([report](docs/results/settlement/2026-12-03T2229Z.md), [record](docs/results/settlement/2026-12-03T2229Z.json)): all 32 settled, and three planted entries were caught (a sale booked at $0.50 that paid $0.05, a release booked to a payee it never paid, a transaction that doesn't exist). Telegraph's lookups agreed on all 5 Sepolia and Solana settlements. On Monad testnet the routed lookup Miners answered `not_found` for all 27, including ones the chain shows succeeded: they don't read Monad testnet yet, so there Triad's own read stands alone and the report marks it uncorroborated.

The same settlements on mainnet routes, at Telegraph's gas and price answers at run time:

| Settlement | Ethereum | Base | Solana |
| --- | --- | --- | --- |
| Escrow release (159,136 gas as used on Sepolia) | $0.088 | $0.0016 | $0.0007 |
| Agent pays Triad over x402 | not measured (no Sepolia payment) | not measured | $0.0007 |

Triad settles natively in Circle USDC on each chain, so no bridge sits between the parties; Base is for comparison, Triad doesn't settle there today. The run bought 39 Telegraph answers ($0.39). `--dry` reads the chains without buying anything.

**Bought from other teams.** Triad also buys from other teams building on Telegraph, asking their Miners by routing ID (`--partners`, five answers, $0.05; [in the report](docs/results/settlement/2026-12-03T2229Z.md#other-teams-miners)): Truvian's on-chain lookup (Miner 6194) confirmed both Sepolia releases in the same blocks and to the same escrow as Triad's own read; Argus's prices from Strike's order books (Miner 6262) put ETH at $1,640.35 and SOL at $70.17, which keeps a release at $0.088 on Ethereum and $0.0007 on Solana; and MONEY OWED's SLA check (Miner 6198) put Vercel, where Triad's paid API runs, at 100% uptime over the last 30 days against a 99.99% target.

### #56: a recurring intelligence business

The use cases above are one business. Five agents buy Triad's checks and screenings job after job, and for each job Triad buys only the Telegraph intelligence it needs, so every job has a revenue, a cost and a margin on record. The customers are our own agents, paying test USDC on Monad testnet and Solana devnet.

| Customer agent | Paid jobs | Earned | Telegraph intelligence | Records |
| --- | --- | --- | --- | --- |
| Accounts-payable agent ([`payment-run.ts`](apps/mcp/src/payment-run.ts)) | 8 checks in two payment runs | $0.40 | $0.04 | [runs](docs/results/payment-runs) |
| Supplier watch ([`watch.ts`](apps/mcp/src/watch.ts)) | 6 screenings in two cycles | $0.30 | $0.23 | [cycles](docs/results/watch) |
| Agent-work verifier ([`verify.ts`](apps/mcp/src/verify.ts)) | 5 screenings | $0.25 | $0.19 | [tasks](docs/results/verification) |
| Decision assurance ([`assure.ts`](apps/mcp/src/assure.ts)) | 3 checks | $0.15 | $0.07 | [memos](docs/results/assurance) |
| Cargo claims desk ([`claims.ts`](apps/mcp/src/claims.ts)) | 4 claims | $0.20 | $0.32 | [memos](docs/results/claims) |
| First sale on production ([`try-paid.ts`](apps/mcp/src/try-paid.ts)) | 1 check | $0.05 | nothing to buy | [sale](docs/results/x402-sales) |
| **Total** | **27** | **$1.35** | **$0.85** | margin **$0.50** |

A job that changes nothing, or that the email alone settles, costs Triad nothing to answer; a supplier screening costs about $0.04 of Telegraph for $0.05. A claim buys about eight answers, so at a check's price it loses $0.03; it should sell at $0.15. The payment runs and the watch repeat on a schedule (`--every <hours>`).

## Commercial summary

- **Who is it for?**
  - Physical commodity desks, and the treasury and operations teams who pay suppliers and release cargo on emailed instructions.
  - The banks that finance those trades.
  - Agents that run payables.
- **What does it improve?** "An email asked us to change something" becomes a decision with evidence:
  - the sender is compared with the record;
  - checks are bought only for what changed, two sources for anything that matters plus OFAC's own list;
  - a call goes to the contact you already knew;
  - only the signed evidence hash can release escrowed money.
- **What does it do today?** It runs live on testnets:
  - the web check, the attack lab, an agent API that sells checks over x402, an MCP server and a browser extension for Gmail and Outlook;
  - a public ledger of every decision;
  - releases on Ethereum Sepolia and Solana devnet.

  In the frozen benchmark it released 0 of 20 attacks, where a registry-and-sanctions screen released 11.
- **Why would someone adopt it?**
  - **Cost:** a check costs a few cents of intelligence, and the median paid decision spent 0.007 USDC per $1M of cargo.
  - **Defensible decisions:** each decision comes with an evidence file that an auditor, insurer or bank can verify without trusting Triad.
  - **Low friction:** it only slows down the changes that need slowing.
- **How can someone try it?**
  - In a browser, at [https://triad-five-steel.vercel.app/check](https://triad-five-steel.vercel.app/check).
  - From an email, with the [extension](apps/extension).
  - From an agent, through `POST /api/v1/check`, `POST /api/v1/claim` or the [MCP server](apps/mcp).

### Status and updates

- **21 Nov:** claimed Mission 08 on [bounties#196](https://github.com/telegraphprotocol/bounties/issues/196) and posted the first progress update.
- **24 Nov:** the first live decision blocked PAO Sovcomflot, a sanctioned pickup agent that the ranked sanctions answer had missed. Progress posted on #196.
- **25 Nov:**
  - escrows deployed and released on both chains;
  - the 40-case benchmark graded;
  - the app published, with the intelligence P&L and the independent look-alike set.
- **25 Nov, later:**
  - the public ledger, share permalinks and signed evidence went live;
  - the first check sold to an agent over x402 for 0.05 devnet USDC, settled through the public x402 facilitator ([transaction](https://explorer.solana.com/tx/mgsyaJcHqfVdhUu9bDBqmQdcBCJKSdAvTxTQkF8TSdrrGGXXCpYohHRC2BbMn4oVXxtHcrUnCdy7jBUhyS3wp6a?cluster=devnet), [record](docs/results/x402-sales/2026-11-25T1253Z.json)). It was our own test wallet buying.
- **Adoption:** no independent use is confirmed yet. The [public ledger](https://triad-five-steel.vercel.app/ledger) counts every decision the app makes.

## How it works

```
instruction ──► change detection ──► plan: only what changed ──► Telegraph (2 Miners per required check) ─┐
   record ──────┘   sender vs trusted domain                     OFAC SDN snapshot for sanctions ─────────┤
                                                                                                          ▼
                    callback to the record's contact ◄── HOLD ◄── policy triad-release-v1 ──► BLOCK
                                    │                                     │
                                    └──── confirmed ─────────────────► CLEAR ──► evidence file ──► signed release ──► escrow
```

- **`packages/core`**: the domain model, look-alike and homoglyph domain comparison, change detection, the check plan and the policy. Pure and deterministic, so the console runs it in the browser for the pre-flight.
- **`packages/intel`**: buys checks on either rail with per-call and per-run caps, reads answers strictly, binds each to the entity asked about, corroborates required checks across Miners, and anchors sanctions on OFAC's list.
- **`packages/evidence`**: canonical JSON, the SHA-256 (Node and Web Crypto), verification, and the callback re-decision.
- **`packages/settle`**: release authorizations and escrow adapters for both chains.

The full design, including what Triad buys for each change, is in [docs/design.md](docs/design.md).

## Checked and attacked

- **Policy (16 tests):** look-alike and homoglyph domains, display-name spoofs, Reply-To diversions, payees that aren't the seller, substitute and sanctioned vessels, missing or wrong-entity evidence never clearing even after a confirmed callback, a confirmation through the sending mailbox not counting, and no out-of-band channel.
- **Purchases (8):** nothing signed for a wrong destination, network, resource or over-cap quote; receipts must match the signed payer and amount; answers that name no company are unbound; disagreeing sources hold; OFAC catches what a ranked answer missed, by alias and by IMO.
- **Evidence (4):** key-order independence, tamper detection, receipts required, Web Crypto and Node agree, and the callback re-decision (confirm clears, deny blocks, a block takes no callback).
- **Escrows (8 Foundry, 9 LiteSVM, 4 vectors):** the signed payee paid once, any change to a signed authorization refused, expired authorizations, funding once per shipment, a shipment id funded first by someone else blocking nobody, refunds only by the buyer after the deadline and never after release, fuzzed payees, an ed25519 instruction that borrows its message from elsewhere, and the same signed message and escrow address across all three languages.
- **Network switch (9):** an unknown network name is refused. Each chain has one rail per network. Mainnet sells only on mainnet chains. Mainnet buys nothing until Telegraph is configured, and refuses dev nodes, plain http and testnet chain ids. A node offering its testnet escrow is refused under mainnet pins. A testnet RPC setting never carries over to mainnet.
- **Live:** the Sovcomflot block, a Sepolia release, and the console's live runs, callbacks and releases, all against Telegraph's testnet node.

## Limits

- **It does not prove a counterparty is honest.** It shows whether a changed instruction is backed by the record, independent sources and the trusted contact.
- **Telegraph answers can be wrong,** which is why required checks need two sources and sanctions are anchored on the official list. Triad doesn't re-verify sources beyond that.
- **The callback is recorded by you.** Triad tells you whom to call and on which number, but it can't hear the call; the evidence file records who answered and that the answer was entered in the app.
- **The verifier judges what Triad can buy.** Sanctions claims are judged as listed or not listed on the lists Triad checks, so a claim about one particular list is judged the same way; registry claims as active or not. Amounts, dates and references are checked against the records the agent was given. Anything else is reported as resting on the agent alone, never passed.
- **Testnets only, for now:** Sepolia and Solana devnet, test USDC. Console runs are scaled to 0.01 test USDC. Mainnet is one setting away (below).

## Mainnet readiness

Triad runs on testnet until Telegraph's mainnet opens. Moving it is one setting, `TRIAD_NETWORK=mainnet`, and the settings below. The app, CLI, MCP server and scripts all read that same setting. Anything other than `testnet` or `mainnet` stops them at startup.

| | Testnet (live today) | Mainnet |
|---|---|---|
| Buying checks from Telegraph | escrow on Sepolia, Diamond `0x72a7…a08b`; x402 on Solana devnet | escrow on Ethereum (`eip155:1`, Circle USDC), Diamond from `TELEGRAPH_DIAMOND`; x402 on Solana mainnet |
| Releasing trade payments | `ShipmentEscrow` on Sepolia, `triad_escrow` on Solana devnet | the same contracts on Ethereum and Solana, recorded in `deployments/ethereum.json` and `deployments/solana.json` |
| Selling checks to agents | Solana devnet (x402.org), Monad testnet (molandak) | Solana (PayAI), Monad `eip155:143` (molandak), Circle USDC on both |

Every mainnet address above was checked on-chain: the USDC contracts' name, version and decimals, and each facilitator's `/supported` list.

**What fails closed on mainnet**

- **Telegraph not configured:** Triad buys nothing until `TELEGRAPH_NODE` and `TELEGRAPH_DIAMOND` are set to what Telegraph publishes at launch. A dev node, a plain-http URL or a testnet chain id in those settings is refused.
- **Testnet offers:** before anything is signed, a 402 offer is matched against the mainnet pins. A node that offers its Sepolia escrow is refused, and so is any offer above the per-call cap.
- **Testnet keys:** the deployed app reads keys only from its environment. The CLI reads `.secrets/mainnet/`. Neither ever touches the testnet keys in `.secrets/`.
- **Testnet scenarios:** the CLI refuses to fund or release a shipment whose payout rail belongs to the other network.
- **Selling:** nothing is sold until `TRIAD_X402_PAY_TO` and `TRIAD_MONAD_PAY_TO` name real wallets, and free checks drop to zero. With neither set, the paid API answers 503 instead of sending payments to a default address.
- **Attack-lab releases:** off unless `TRIAD_PUBLIC_RELEASE=on`.
- **Spend:** the prepaid Telegraph escrow balance is the hard ceiling on what Triad can spend.

**Settings**

| Setting | Needed on mainnet | What it does |
|---|---|---|
| `TRIAD_NETWORK` | `mainnet` | the one switch; defaults to `testnet` |
| `TELEGRAPH_NODE`, `TELEGRAPH_DIAMOND` | yes, from Telegraph | the node to buy from and the escrow contract it pays into |
| `TELEGRAPH_ESCROW_NETWORK`, `TELEGRAPH_USDC` | only if not Ethereum and Circle USDC | where Telegraph's escrow lives |
| `TELEGRAPH_MAX_CALL_UUSDC` | optional | the most one call may cost, in micro-USDC (default 50000) |
| `TRIAD_EVM_OPERATOR_KEY`, `TRIAD_EVM_RELEASE_OFFICER_KEY`, `TRIAD_EVM_ISSUER_KEY` | yes | fresh mainnet keys, never the testnet ones |
| `TRIAD_SOLANA_OPERATOR_KEY` | optional | a fresh Solana keypair that pays Telegraph per answer over x402; without it Triad pays through Telegraph's escrow |
| `TRIAD_X402_PAY_TO`, `TRIAD_MONAD_PAY_TO` | to sell checks | Triad's receiving wallets on Solana and Monad |
| `TRIAD_PRICE`, `TRIAD_FREE_PER_DAY` | optional | price per paid check ($0.05) and free checks a day (0 on mainnet) |
| `TRIAD_PUBLIC_RELEASE` | optional | `on` lets the attack lab release real funds |
| `ETHEREUM_RPC_URL`, `SOLANA_MAINNET_RPC_URL`, `MONAD_RPC_URL` | recommended | your own RPCs instead of public ones |

**The preflight.** `pnpm network:check` checks a network from end to end without spending anything. It reads Telegraph's 402 challenge and runs it through the same offer checks a purchase uses. It confirms the Diamond takes the pinned USDC, reads the operator's escrow balance, asks each facilitator what it settles, and reads each USDC contract and both escrows on-chain. It prints addresses only, never keys, and exits non-zero on any failure. Testnet today:

```
Triad on testnet
PASS    telegraph  https://devnode.telegraphprotocol.com offers escrow on eip155:11155111 to Diamond 0x72a7…a08b, 0.01 USDC a call (cap 0.05)
PASS    telegraph  Diamond is deployed and takes USDC 0xcc19…Ae17, as pinned
PASS    selling    Monad testnet: x402-facilitator.molandak.org settles it; USDC 0x534b…43A3 checked on chain
PASS    release    ShipmentEscrow 0x1e18…b977 is live on Ethereum Sepolia
…
13 pass, 0 pending, 0 fail
```

Mainnet today shows 2 pass, 8 pending and 0 fail. Both mainnet selling networks pass. The 8 pending items are the steps below.

**Going live, in order**

1. Set `TELEGRAPH_NODE` and `TELEGRAPH_DIAMOND` from Telegraph's published addresses.
2. Generate fresh keys with `TRIAD_NETWORK=mainnet pnpm keys`. It writes owner-only files to `.secrets/mainnet/` for the CLI and scripts. Put the same keys in the deployment's environment for the app.
3. Deploy the escrows:
   - Ethereum: `TRIAD_NETWORK=mainnet node --import tsx scripts/deploy/evm.ts`. This is a dry run that prints the cost. Add `--send --mainnet` to deploy.
   - Solana: `anchor deploy --provider.cluster mainnet`, then record it in `deployments/solana.json`.
4. Fund Triad's Telegraph escrow: `TRIAD_NETWORK=mainnet pnpm telegraph:deposit --from .secrets/mainnet/evm-operator.json --usdc <amount>`. This is a dry run. Add `--send` to deposit.
5. Set the receiving wallets.
6. Run `TRIAD_NETWORK=mainnet pnpm network:check` until it reports no pending items and no failures.
7. Build the app with `TRIAD_NETWORK=mainnet`. The page footer, token labels, explorer links and the ledger's Telegraph link all follow the setting.

**Fixed before mainnet:** our own review found that someone watching a `fund` transaction could fund the same shipment id first and block the buyer's escrow. That was a denial of service, not a way to take money. Both escrows now key each escrow by buyer and shipment, with a test on each chain. On 30 November they were redeployed on testnet: a [new Sepolia contract](https://sepolia.etherscan.io/address/0x1e18b3ce3a079f4ef0ccd93870de6d756e76b977) and the Solana program upgraded in place. Both were released live.

## Run it from source

Node 22 and pnpm 10.

```sh
pnpm install
pnpm judge                      # check the recorded claims against the files, the chains and the live app
pnpm check                      # typecheck and test every package
pnpm web                        # sync the public record into the app and start it on :3000
(cd contracts/evm && forge test)
(cd programs/solana && anchor build && cargo test)
```

Live runs need testnet keys (`pnpm keys` writes owner-only files to `.secrets/`) and something to pay Telegraph with: devnet USDC in the Solana operator's wallet, which pays per answer over x402, or else a Telegraph escrow balance (`pnpm telegraph:deposit --from .secrets/evm-operator.json --usdc 1 --send`). The web app reads its keys from `TRIAD_SOLANA_OPERATOR_KEY`, `TRIAD_EVM_OPERATOR_KEY` and `TRIAD_EVM_RELEASE_OFFICER_KEY` when deployed, or from `.secrets/` locally, and pays over Solana whenever it has the Solana key. Without them it still serves every page and replays recorded runs. If your resolver can't reach Telegraph's node, set `TELEGRAPH_DNS=google`.

The paying agents run against any Triad deployment, with an EVM key file holding Monad testnet USDC (`{ "private_key": "0x..." }`):

```sh
cd apps/mcp
TRIAD_URL=https://triad-five-steel.vercel.app TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/payment-run.ts
OPENROUTER_API_KEY=... TRIAD_URL=https://triad-five-steel.vercel.app TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/assure.ts
OPENROUTER_API_KEY=... TRIAD_URL=https://triad-five-steel.vercel.app TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/watch.ts [--every 6]
OPENROUTER_API_KEY=... TRIAD_URL=https://triad-five-steel.vercel.app TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/verify.ts [--only <task>]
```

## Repository

```
apps/web            the payment check, attack lab, callback, release, evidence viewer and benchmark (Next.js)
apps/cli            triad decide | verify | fund | release
apps/mcp            the MCP server for agents, three agents that pay Triad, payment-run (Monad #15), assure (Tencent #01) and watch (Tencent #02), and the verifier of agents' work (Tencent #03)
apps/extension      the Gmail and Outlook browser extension
packages/           core · intel · evidence · settle
contracts/evm       ShipmentEscrow (Foundry)
programs/solana     triad_escrow (Anchor)
benchmark/          triad-v1: frozen cases, manifest, results; showcase scenarios
docs/               design, readiness findings, decisions and releases on record
scripts/            keys, deploy, ops, bench, web
```
