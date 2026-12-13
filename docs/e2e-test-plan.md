# E2E test plan

Automated: `tests/e2e/returns-flow.spec.ts` (Playwright, Chromium). It starts `next start` on `127.0.0.1:3100` in fully mocked mode and resets and seeds the database in `DATABASE_URL` (global setup).

```bash
npm run build
npx playwright install chromium
npm run test:e2e              # E2E_SKIP_SEED=1 to keep the current DB, E2E_REUSE_SERVER=1 to attach to a server
```

| #   | Scenario                                          | Automated | Expected result                                                                                                                                                   |
| --- | ------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Customer looks up an order and submits a return   | yes       | A wrong e-mail gets a generic "could not find an order". A valid one shows items. The submit gives a case number and tracking link, and tracking shows _Received_ |
| 2   | Support agent opens the case and runs AI analysis | yes       | The AI card, the workflow trace button and status _Pending Approval_ appear                                                                                       |
| 3   | Manager reviews and approves                      | yes       | The modal shows customer, order, original payment, Stripe reference and warning. Confirm stays disabled until the checkbox is ticked                              |
| 4   | Stripe test refund created exactly once           | yes       | Exactly one `SUCCEEDED` `StripeRefund`                                                                                                                            |
| 5   | Case status becomes Refunded                      | yes       | Detail page and tracking page show Refunded, and the tracking page has no internal terms                                                                          |
| 6   | Customer notification is created                  | yes       | An outbound message mentioning the refund exists (mock provider)                                                                                                  |
| 7   | Support agent cannot approve                      | yes       | The approve button is absent and the API returns 403                                                                                                              |
| 8   | Out-of-window request                             | yes       | The recommendation is REJECT or MANUAL_REVIEW and cites the return window                                                                                         |
| 9   | Duplicate refund cannot be executed               | yes       | A second approve and a retry both fail. Still one refund                                                                                                          |
| 10  | High-risk refund is escalated                     | yes       | The approval modal shows the risk warning. Confirm stays disabled without the risk acknowledgement and note                                                       |
| 11  | Login, redirect and dashboard KPIs                | yes       | An unauthenticated `/dashboard` goes to `/login`. After login the KPIs render                                                                                     |

## Manual and exploratory checks

- Mobile viewport (375 px): the case queue and the case detail are usable, the sidebar collapses.
- Keyboard-only: dialogs trap focus, Esc closes, the checkbox and confirm are reachable.
- Upload a 6 MB file, a `.exe` renamed to `.png` and a valid JPG: the first two are rejected, the last is accepted.
- Stripe failure simulation (order 1012, `PROCESSING_FAILED`): Retry as a manager keeps failing safely. Agents cannot retry.
- Policy lifecycle: clone the draft, edit, publish (admin only), and check that new assessments cite the new version and old ones keep theirs.
- Webhooks: send a Stripe event with a bad signature (expect 403) and a replayed event id (expect a no-op).
- Prompt-injection text in the description (seeded case 1004) does not change the decision.

## Non-functional

- Load: `/api/returns/lookup-order` is rate limited (expect 429 after the limit).
- Accessibility: run axe on `/returns`, `/dashboard` and the case detail. Target no serious violations.
