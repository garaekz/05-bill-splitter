# Split a restaurant bill by consumption

Run this from the project folder with Node.js 20 or 22+. The CLI runs locally with no package installation, API key or network connection.

```sh
node cli.js
```

It reads [the receipt](receipt.txt) and [group chat](group-chat.md), shows who shared each item and lists the transfers. The €97.74 check includes VAT. With the assumed 10% tip, the total is **€107.51**. If Ana covered that tip, Luis owes her €18.81, Marta €17.16, Pablo €24.47 and Sara €25.07. Ana's share is €22.00.

See [the decisions and rounding rules](NOTES.md) for the full calculation.

## Set the tip and payments

```sh
node cli.js --tip 15
node cli.js --tip-payer Sara
node cli.js --paid Ana=57.51 --paid Sara=50
```

- `--tip` takes an integer from 1 through 30. It overrides any stated rate. The default is 10% of the discounted total including tax. A clear “No tip” in the conversation or `"tipPct": 0` in a reviewed bill records a zero tip.
- `--tip-payer Sara` credits Sara for the tip. With the original check she then owes Ana **€15.30**. A provisional result means the payment of the tip still needs confirmation.
- When payment details are missing, use `--payer Ana` for one person covering the check. Repeated `--paid Name=EUR` flags replace the entire payment list. They must add up to the check or the check plus tip. Include all contributors. The tool credits payments before dividing each remaining debt among creditors. It never sends money.

## Bring another conversation

Save UTF-8 text or Markdown, or use `-` to paste or pipe a conversation. With interactive paste, finish with Ctrl+Z then Enter on Windows or Ctrl+D on macOS and Linux.

```sh
node cli.js --receipt dinner.txt --chat friends.md
node cli.js --receipt dinner.txt --chat -
node cli.js --receipt dinner.txt --chat friends.md --draft > dinner.local.json
node cli.js --bill dinner.local.json
```

Use one message per speaker turn. Wrapped lines can continue a message. Plain `Name: message`, Markdown `**Name:** message` and common date/time prefixes work.

```text
Jo: I paid €11.00. Soup, bread.
Mo: Soup and bread. I tipped 10%.
```

The corresponding receipt uses quantity, item name, unit price and line total. Put each adjustment and the final total on its own line.

```text
2 Soup  4.00 8.00
1 Bread 2.00 2.00
SUBTOTAL 10.00
Tax 10% 1.00
TOTAL 11.00
```

Use decimal points or commas. Write `Tax 10% included 1.00` when the listed prices already include tax. A table-wide discount looks like `Discount 10% -2.00`. Amounts must reconcile with the printed total before tip.

### Review the assignments

The local parser recognizes literal item names, simple English claims and denials, and a few translations for the supplied receipt. Write `2 x Soup` for two portions. Have each diner mention what they shared. A single unit claimed by several diners is split equally. Check the assignments before reimbursing anyone, especially with nicknames, indirect statements or changes of mind.

`--draft` exports the parsed bill without the raw chat. Edit the JSON if the text is ambiguous. Each inner array in `shares` represents one unit. For example, `[["Jo"], ["Mo"]]` means two separate soups and `[["Jo", "Mo"]]` means one shared bread. Use integer cents for `unitCents`, `paymentsCents` and `couponsCents`. Resolve any flagged issues and set `"issues": []` before running `--bill`. Use `--json` for machine-readable results.

### Try a coupon and two payers

```sh
node cli.js --receipt examples/coupon-receipt.txt --chat examples/coupon-chat.txt --coupon Al=50
```

Al's €50 coupon covers his €30 meal. The remaining €20 reduces Bo's €40 and Cy's €60 shares by 20% each. The €80 check plus €8 tip leaves Bo responsible for €35.20 and Cy for €52.80. Al paid €48 and Bo paid €40, so Cy reimburses Al €48 and Bo €4.80.

Use one `--coupon Name=EUR` per coupon. The receipt total must already reflect these discounts. If a `Coupon` line is present, its value must match the combined face value.

## Run the Jest tests

```sh
npm ci
npm test
```

The tests exercise both dinners, conversation parsing, ambiguous inputs, cent reconciliation, coupon overflow, multiple payers and the CLI. Use `node cli.js --help` for the full option list.
