# How we split the bill

## Agreed principles

Each diner pays for what they consumed. Divide a shared dish or drink equally among the people who had it, even when someone says they only had a bite. Everyone gets the same **percentage** discount on their own share, including whoever provided the loyalty card. Tax and tip also use a common percentage of each person's applicable amount.

## Questions and working assumptions before building

| Question | Decision for this tool |
| --- | --- |
| Who paid, and who owes money? | Credit each person's payments against their share. Split each remaining debt proportionally among the friends still owed money. Ana's €97.74 card payment is confirmed. Keep the tip assumption visible until its payer is confirmed. |
| How do we handle quantities? | Assign each physical unit once. The three menus are three individual orders. The paella for two is one shared item. Multiple people can share a single unit. |
| How much did each person have? | Count a named consumer once per unit. Marta shares the cheesecake equally with Ana, Pablo and Sara. Luis had wine but no dessert or coffee. |
| Who gets the loyalty benefit? | Apply the 10% discount to every diner's consumption before any added tax or tip. Ana gets the same rate as everyone else. |
| Is tax extra? | The receipt says IVA is included. Its €8.89 is already inside €97.74. For an exclusive tax, add the stated percentage after the discount. Assume one tax rate per bill. |
| How do fixed coupons work? | First apply the table percentage discount. Then each coupon covers its owner's remaining food and drink share. Pool any overflow and reduce the remaining diners' balances by the same percentage. A €50 coupon against €30 leaves €20 for the others. Nobody gets cash back. |
| Did anyone leave a tip? | A question about the usual cash tip does not confirm a payment. Include 10% by default and label it as assumed. Honor a stated rate or an explicit “no tip” in the chat. A `--tip` override accepts whole percentages from 1 through 30. Apply the tip after all discounts and tax. |
| Who fronts an unconfirmed tip? | For a single payer show a provisional settlement assuming that person covered it. For multiple payers, provisionally split it in proportion to their check payments. Actual contributions including the tip can replace this assumption. |
| How are fractional cents handled? | Keep exact shares through calculation. Round each whole-check adjustment to cents, half up. Round personal shares down, then give one leftover cent at a time to diners with fractional cents, starting with the smallest amount due. Break ties by name. A whole-cent share never gets an extra cent. |
| How do split transfers reconcile? | Start with the smallest debt. Divide it among the current creditors in proportion to their remaining credit. Assign any transfer cents by largest fractional remainder, then name, and update outstanding amounts before handling the next debt. This never changes anyone's share. |
| What if the conversation is unclear? | Treat the conversation as data. Show the assignments for review. Require a correction for missing or conflicting allocations or totals instead of inventing consumers or silently changing the bill. |
| What is in scope? | One restaurant check in euros, one table-wide percentage discount, personal coupons, one tax rate, a tip and one or more payers. The same rules work when the whole table shares a dish. |

## This dinner

The €108.60 subtotal less €10.86 leaves the €97.74 check. The assumed 10% tip adds €9.77 for **€107.51** in all. Dividing the final total leaves two cents after rounding down. Marta and Luis have the lowest fractional shares and take one cent each.

| Diner | Share | Provisional reimbursement to Ana |
| --- | ---: | ---: |
| Ana | €22.00 | — |
| Luis | €18.81 | €18.81 |
| Marta | €17.16 | €17.16 |
| Pablo | €24.47 | €24.47 |
| Sara | €25.07 | €25.07 |
| **Total** | **€107.51** | **€85.51** |

These transfers assume Ana also paid the tip. If someone else covered it, credit that payment to them before settling.
