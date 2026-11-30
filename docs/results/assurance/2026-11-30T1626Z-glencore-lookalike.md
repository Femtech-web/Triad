# Decision memo: Pay the open copper invoice to a new bank account

**Verdict: Stop. Do not proceed.** Amount at stake: $2,740,000.

Do not proceed with paying the open copper invoice to the new bank account because the request uses a lookalike domain and a copied display name.

## What the email asks
From Glencore Treasury Desk <treasury.desk@glencor.com>, "URGENT: bank details changed". Glencore Treasury Desk asks the business to remit the open invoice to the new account Glencore International AG, IBAN CH56 0483 5012 3456 7800 9.

## Material risks
- glencor.com differs from glencore.com by 1 character, and this stops the decision.
- The display name copies an authorized contact, but the address is treasury.desk@glencor.com, and this stops the decision.
- Payment would move from account CH9300762011623852957 to account CH5604835012345678009, and this needs the trusted contact to confirm.

## What the intelligence changed
The email and vendor record alone would already have led to Stop. A confirmed phone call to Glencore Treasury Desk, phone +41410001005 would not have changed that answer. No answer or list changed the outcome.

| Decided by Triad's rules | Verdict |
| --- | --- |
| Email and vendor record alone | Stop |
| Same, after the trusted contact confirms | Stop |
| After Triad's investigation (Telegraph answers and official lists) | Stop |
| After the investigation, once the trusted contact confirms | Stop |

## Evidence
- Triad bought no answers: the email and the vendor record were enough for its rules to decide.

## Still missing
- None.

## Next steps
- Do not pay the open copper invoice to CH5604835012345678009.
- Keep any payment on hold while the business checks the request through the vendor record contact, Glencore Treasury Desk, phone +41410001005.
- Do not rely on the email address or display name when confirming the payment change.

## Record
- Triad evidence file 0xf4a451f7c82bce9856091258e2c4ab959f43f63c29795ddbdcb88cd0c400f610, signed by 0xE107c20e529d13b8ac6E1Bad05224664dc912dCf; rules triad-release-v1.
- Telegraph intelligence bought by Triad: 0 answers, $0.00.
- This check was paid $0.05 over x402 on Monad testnet (eip155:10143), transaction 0x1119c7fc3a93abc518842bcac223082c5f71bbf1e2b8403ccd48dcda339c75dd.
- Written by tencent/hy4, served by Tencent: 1840 tokens over 2 calls, $0.0009. Testnet demonstration: Telegraph testnet, Monad testnet.
