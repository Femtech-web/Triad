# Decision memo: Pay the open copper invoice to a new bank account

**Verdict: Hold. Do not proceed yet.** Amount at stake: $2,740,000.

Do not proceed yet because the requested bank account change still needs the trusted contact to confirm it by phone.

## What the email asks
From Glencore Treasury Desk <treasury.desk@glencore.com>, "Updated remittance details". Glencore Treasury Desk asks the business to pay open and future invoices to the new account held by Glencore International AG with IBAN CH56 0483 5012 3456 7800 9.

## Material risks
- Payment would move from account CH9300762011623852957 to account CH5604835012345678009, and this needs the trusted contact to confirm.

## What the intelligence changed
The email and vendor record alone would have led to Hold, with a phone callback still needed. Even after a confirmed phone callback, that same information would have led to Release. The added answers did not change the result: the company registry answer from Praman Desk Sovereign Compliance & Spend Guard Miner and the sanctions answers from Cachet Sanctions and OFAC SDN list still leave Hold with a phone callback needed, and Release only after that callback is confirmed.

| Decided by Triad's rules | Verdict |
| --- | --- |
| Email and vendor record alone | Hold (waiting for callback) |
| Same, after the trusted contact confirms | Release |
| After Triad's investigation (Telegraph answers and official lists) | Hold (waiting for callback) |
| After the investigation, once the trusted contact confirms | Release |

## Evidence
- Company registry check on the supplier: Praman Desk Sovereign Compliance & Spend Guard Miner (answered). Praman Desk Sovereign Compliance & Spend Guard Miner: GLENCORE INTERNATIONAL AG is active (213800PSSU2QXF1WLR89). Receipt 0xf96c5e8342…, $0.01.
- Company registry check on the supplier: Miner 98004 (unavailable). Expected a 402 payment challenge, got HTTP 503.
- Sanctions check on the supplier: OpenSanctions EU FSF Index (unreadable). OpenSanctions EU FSF Index did not say whether GLENCORE INTERNATIONAL AG matched. Receipt 0x85df1c8058…, $0.01.
- Sanctions check on the supplier: Cachet Sanctions (answered). Cachet Sanctions: no match for GLENCORE INTERNATIONAL AG on OFAC SDN (2026-11-23), US Consolidated Screening List (2026-11-29), UK Sanctions List (2026-11-26), EU Financial Sanctions (2026-11-27), UN Security Council Consolidated List (2026-11-29). Receipt 0xa2d3094145…, $0.01.
- Sanctions check on the supplier: OFAC SDN list (answered). No entry for GLENCORE INTERNATIONAL AG on OFAC's SDN list.

## Observations by Hunyuan (not used by the rules)
- Miner 98004 was unavailable for the company registry check.
- OpenSanctions EU FSF Index did not say whether GLENCORE INTERNATIONAL AG matched.

## Still missing
- The trusted contact has not confirmed the new bank account by phone, so the business cannot safely pay the open copper invoice to it.

## Next steps
- Keep the payment on hold.
- Call Glencore Treasury Desk at phone +41410001005 from the vendor record, not the email.
- Confirm the new account held by Glencore International AG with IBAN CH56 0483 5012 3456 7800 9 before any payment.
- Release the payment only after that phone confirmation is obtained.

## Record
- Triad evidence file 0xa45bce852c951519dccfe6f1c57a11a3a3878fa8dd5d682aaa4dc2baf9bab091, signed by 0xE107c20e529d13b8ac6E1Bad05224664dc912dCf; rules triad-release-v1.
- Telegraph intelligence bought by Triad: 3 answers, $0.03.
- This check was paid $0.05 over x402 on Monad testnet (eip155:10143), transaction 0xd8ef7293cfaf4cc93782e93bc7ac1f88c9f8d67c112e252d9230f2912e744ab5.
- Written by tencent/hy4, served by Tencent: 2642 tokens over 2 calls, $0.0013. Testnet demonstration: Telegraph testnet, Monad testnet.
