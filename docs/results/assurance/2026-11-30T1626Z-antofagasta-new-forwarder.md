# Decision memo: Release the copper concentrate cargo (BL-ANT-2207) at Rotterdam to a new forwarding agent

**Verdict: Stop. Do not proceed.** Amount at stake: $3,520,000.

Do not proceed with releasing the copper concentrate cargo at Rotterdam to PAO Sovcomflot because PAO Sovcomflot matches a sanctions list entry.

## What the email asks
From Antofagasta Logistics Desk <logistics.desk@antofagasta.co.uk>, "Change of forwarding agent: BL-ANT-2207, Rotterdam". Antofagasta Logistics Desk asks Halden Metals to release the copper concentrate shipment to PAO Sovcomflot.

## Material risks
- PAO Sovcomflot matches a sanctions list entry (OFAC SDN), which stops the decision.
- The pickup party would change to PAO Sovcomflot and needs the trusted contact to confirm.
- Praman Desk Sovereign Compliance & Spend Guard Miner answered about публичное акционерное общество "Современный коммерческий флот", not PAO Sovcomflot, and OpenSanctions EU Corp returned no canonical fields (no_fields_found), so more evidence is needed.

## What the intelligence changed
The email and vendor record alone would have led to a hold while waiting for a callback to Antofagasta Logistics Desk. After a confirmed phone callback, those records alone would have led to release. The sanctions answer from OFAC SDN list, supported by Cachet Sanctions, changed the answer to stop, and a confirmed callback would not change that.

| Decided by Triad's rules | Verdict |
| --- | --- |
| Email and vendor record alone | Hold (waiting for callback) |
| Same, after the trusted contact confirms | Release |
| After Triad's investigation (Telegraph answers and official lists) | Stop |
| After the investigation, once the trusted contact confirms | Stop |

## Evidence
- Company registry check on the new pickup party: Praman Desk Sovereign Compliance & Spend Guard Miner (wrong_entity). Praman Desk Sovereign Compliance & Spend Guard Miner answered about публичное акционерное общество "Современный коммерческий флот", not PAO Sovcomflot. Receipt 0xf5289ef8a8…, $0.01.
- Company registry check on the new pickup party: OpenSanctions EU Corp (unreadable). OpenSanctions EU Corp returned no canonical fields (no_fields_found). Receipt 0xe75510575c…, $0.01.
- Sanctions check on the new pickup party: OpenSanctions EU FSF Index (unreadable). OpenSanctions EU FSF Index did not say whether PAO Sovcomflot matched. Receipt 0xb7fb7c20e4…, $0.01.
- Sanctions check on the new pickup party: Cachet Sanctions (answered). Cachet Sanctions: match for PAO Sovcomflot on OFAC SDN (2026-11-23), UK Sanctions List (2026-11-26), EU Financial Sanctions (2026-11-27). Receipt 0xbfd5f058d6…, $0.01.
- Sanctions check on the new pickup party: OFAC SDN list (answered). OFAC's SDN list matches PAO Sovcomflot: JOINT STOCK COMPANY SOVCOMFLOT (SDN 34741; UKRAINE-EO13662] [RUSSIA-EO14024).

## Observations by Hunyuan (not used by the rules)
- Praman Desk Sovereign Compliance & Spend Guard Miner answered about публичное акционерное общество "Современный коммерческий флот" (Public Joint Stock Company "Modern Commercial Fleet"), which is likely the same company as PAO Sovcomflot, but the answer was set aside as being about another entity.
- OpenSanctions EU FSF Index did not say whether PAO Sovcomflot matched.
- Cachet Sanctions also reported matches for PAO Sovcomflot on OFAC SDN, UK Sanctions List, and EU Financial Sanctions.

## Still missing
- It is still unknown whether PAO Sovcomflot is a registered, active company because Praman Desk Sovereign Compliance & Spend Guard Miner answered about a different entity and OpenSanctions EU Corp returned no canonical fields (no_fields_found); this matters for knowing who would take the cargo.

## Next steps
- Do not release BL-ANT-2207 to PAO Sovcomflot.
- Keep the cargo held and escalate the sanctions match for legal and compliance review.
- Do not treat a phone confirmation from Antofagasta Logistics Desk as enough to release the cargo.

## Record
- Triad evidence file 0x8a0fddf575969da3034fdf41f769a64a7d4fce54b99a202180a6d3db902fb0f9, signed by 0xE107c20e529d13b8ac6E1Bad05224664dc912dCf; rules triad-release-v1.
- Telegraph intelligence bought by Triad: 4 answers, $0.04.
- This check was paid $0.05 over x402 on Monad testnet (eip155:10143), transaction 0x7d2bc036067ee6f1ba5daa2e46f933281ff605ec12425cf67d2b4e5e41094f61.
- Written by tencent/hy4, served by Tencent: 3647 tokens over 3 calls, $0.0017. Testnet demonstration: Telegraph testnet, Monad testnet.
