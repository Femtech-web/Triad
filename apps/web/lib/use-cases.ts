// Telegraph's commercial use cases built on Triad, each with the agent that runs it and its recorded run. Shared by the
// landing page and the docs; the figures are from the runs in docs/results.

const REPO = 'https://github.com/Femtech-web/Triad';

export interface UseCase {
  id: string; title: string; text: string; facts: [string, string][];
  record: { label: string; href: string }; agent: { label: string; href: string }; docs: string;
}

export const USE_CASES: UseCase[] = [
  {
    id: 'Solana #4', title: 'Verified global trade, settled in stablecoins',
    text: 'Use case 4 of Telegraph’s Solana brief: a buyer-to-supplier payment that independent intelligence holds when something is wrong, and that settles in USDC when the record, the network and the person agree. Triad buys every check over x402 on Solana devnet, releases from its own Anchor escrow, and sells its checks over x402.',
    facts: [['Paid answers on Solana', '208'], ['Attacks released', '0 of 20'], ['Escrow release', 'Solana devnet']],
    record: { label: 'Release on Solana devnet', href: 'https://explorer.solana.com/tx/3LHXMHPicLAX3Pv2GDusYNuAmML3po9n332pnpf8GsiLKBDu3H5gqWp5Xd4rUksFXXoB1WfZ1n7Y65uoGKo1GGyg?cluster=devnet' },
    agent: { label: 'triad_escrow', href: `${REPO}/tree/main/programs/solana` }, docs: '/docs/settlement',
  },
  {
    id: 'Monad #15', title: 'A machine-operated intelligence business',
    text: 'An accounts-payable agent pays Triad $0.05 a check on Monad testnet before each payment run. Triad buys the Telegraph intelligence behind each check and reports revenue, spend and margin.',
    facts: [['Revenue', '$0.20'], ['Intelligence', '$0.04'], ['Margin', '$0.16']],
    record: { label: 'Payment run, 30 Nov', href: `${REPO}/blob/main/docs/results/payment-runs/2026-11-30T1551Z.json` },
    agent: { label: 'payment-run.ts', href: `${REPO}/blob/main/apps/mcp/src/payment-run.ts` }, docs: '/docs/agents#pricing',
  },
  {
    id: 'Tencent #01', title: 'Decision assurance with Hunyuan',
    text: 'A Hunyuan agent reads the supplier’s email, has Triad investigate through Telegraph, and writes the decision memo, showing whether the intelligence changed the outcome. Triad’s rules decide; Hunyuan explains.',
    facts: [['Phone call alone', 'Release $3.52m'], ['With Telegraph', 'Stop']],
    record: { label: 'Sovcomflot memo', href: `${REPO}/blob/main/docs/results/assurance/2026-11-30T1626Z-antofagasta-new-forwarder.md` },
    agent: { label: 'assure.ts', href: `${REPO}/blob/main/apps/mcp/src/assure.ts` }, docs: '/docs/agents#pricing',
  },
  {
    id: 'Tencent #02', title: 'Continuous supplier intelligence',
    text: 'A watch re-screens every supplier on a schedule. When one changes, it holds every pending payment to it and Hunyuan writes the investigation. A freight carrier onboarded clean in 2021 now matches OFAC’s SDN list.',
    facts: [['Payment held', '$486,000'], ['Before it was due', '3 Dec']],
    record: { label: 'Sovcomflot investigation', href: `${REPO}/blob/main/docs/results/watch/2026-11-30T1653Z-sovcomflot.md` },
    agent: { label: 'watch.ts', href: `${REPO}/blob/main/apps/mcp/src/watch.ts` }, docs: '/docs/agents#screen',
  },
  {
    id: 'Tencent #03', title: 'Independent verification of an agent’s work',
    text: 'Hunyuan reads another agent’s answer into quoted claims; Triad buys its own evidence through Telegraph and fixed rules judge each claim. It caught an agent saying PJSC Lukoil is not on the SDN list (it is, SDN 17248). Also an MCP tool, verify_agent_work.',
    facts: [['Tasks', '5'], ['Incorrect · Incomplete · Fulfilled', '1 · 3 · 1']],
    record: { label: 'Five verified tasks', href: `${REPO}/blob/main/docs/results/verification/2026-11-30T1727Z.md` },
    agent: { label: 'verifier.ts', href: `${REPO}/blob/main/apps/mcp/src/verifier.ts` }, docs: '/docs/use-cases#tencent-03',
  },
  {
    id: 'NVIDIA #22', title: 'Cost per fulfilled task, on Triad’s own work',
    text: 'Four NVIDIA Nemotron models, Hunyuan and Claude read the same 40 emails for what each asks to change. Fixed code scores every reading and replays Triad’s decision with the Telegraph answers recorded for that case. Nemotron 3 Ultra read all 40 exactly at a ninth of Claude’s cost. It re-runs on a schedule.',
    facts: [['Nemotron 3 Ultra', '40/40 · $0.00066'], ['Hunyuan hy4', '39/40 · $0.00013'], ['Claude Sonnet 5.5', '40/40 · $0.00618']],
    record: { label: 'Model run, 2 Dec', href: `${REPO}/blob/main/docs/results/economics/2026-12-02T1227Z.md` },
    agent: { label: 'economics.ts', href: `${REPO}/blob/main/apps/mcp/src/economics.ts` }, docs: '/docs/use-cases#nvidia-22',
  },
  {
    id: '#31', title: 'Marine cargo claims, decided on evidence',
    text: 'A Hunyuan agent reads the claim letter. Triad screens the claimant and the carrying vessel through Telegraph and OFAC’s list, reads the weather recorded where and when the loss is claimed, and its rules decide pay, refer or deny; Hunyuan writes the adjuster’s memo. Any agent can send a claim to POST /api/v1/claim.',
    facts: [['Claims decided', '4'], ['Pay · Refer · Deny', '1 · 2 · 1'], ['Telegraph answers', '32 · $0.32']],
    record: { label: 'Sanctioned feeder, denied', href: `${REPO}/blob/main/docs/results/claims/2026-12-03T2212Z-transhipped-sanctioned-feeder.md` },
    agent: { label: 'claims.ts', href: `${REPO}/blob/main/apps/mcp/src/claims.ts` }, docs: '/docs/use-cases#claims',
  },
  {
    id: '#33', title: 'Security operations, tied to the payments at risk',
    text: 'Each alert is investigated through Telegraph: a sender domain’s mail records, URL verdict and certificate, a CVE’s severity from two Miners. Triad adds which supplier a domain imitates and the payments to it that are pending, which systems run an affected version (OSV) and whether the flaw is exploited (CISA KEV). Fixed rules set each priority; Hunyuan writes the incident report.',
    facts: [['Alerts investigated', '5'], ['Critical · High · None', '2 · 2 · 1'], ['Invoices held', '$3.92m'], ['Telegraph answers', '13 · $0.13']],
    record: { label: 'Security desk, 3 Dec', href: `${REPO}/blob/main/docs/results/security/2026-12-03T2247Z.md` },
    agent: { label: 'security.ts', href: `${REPO}/blob/main/apps/mcp/src/security.ts` }, docs: '/docs/use-cases#security',
  },
  {
    id: '#54', title: 'Cross-chain settlement, reconciled against the books',
    text: 'Every settlement on Triad’s books, the x402 payments agents made to it on Monad and Solana and its escrow releases on Sepolia and Solana, is read back from its chain and looked up through Telegraph, and judged settled, incomplete or inconsistent. Planted errors are caught. Each route is then priced on mainnet with Telegraph’s gas and price answers.',
    facts: [['Settlements reconciled', '32 of 32'], ['Planted errors caught', '3 of 3'], ['A release on Ethereum · Base · Solana', '$0.088 · $0.0016 · $0.0007'], ['Other teams’ Miners', 'Truvian · Argus · MONEY OWED']],
    record: { label: 'Reconciliation, 3 Dec', href: `${REPO}/blob/main/docs/results/settlement/2026-12-03T2229Z.md` },
    agent: { label: 'settlement.ts', href: `${REPO}/blob/main/apps/mcp/src/settlement.ts` }, docs: '/docs/use-cases#settlement',
  },
  {
    id: '#56', title: 'A recurring intelligence business',
    text: 'Five agents buy Triad’s checks and screenings job after job, and Triad buys the Telegraph intelligence each one needs. Every job is recorded with what it earned and what it cost, so the business shows its margin run by run. The customers are our own agents, on testnets.',
    facts: [['Paid jobs', '27'], ['Revenue', '$1.35'], ['Telegraph intelligence', '$0.85'], ['Margin', '$0.50']],
    record: { label: 'Jobs, costs and margins', href: `${REPO}#56-a-recurring-intelligence-business` },
    agent: { label: 'five agents', href: `${REPO}/tree/main/apps/mcp/src` }, docs: '/docs/use-cases#recurring',
  },
];
