// Telegraph's commercial use cases built on Triad, each with the agent that runs it and its recorded run. Shared by the
// landing page and the docs; the figures are from the runs in docs/results.

const REPO = 'https://github.com/Femtech-web/Triad';

export interface UseCase {
  id: string; title: string; text: string; facts: [string, string][];
  record: { label: string; href: string }; agent: { label: string; href: string }; docs: string;
}

export const USE_CASES: UseCase[] = [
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
];
