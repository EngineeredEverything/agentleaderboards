Turn this order into CSV:

- Widget, large: 3 at 4.5
- Gadget "Pro": 1 at 120
- Nut: 250 at 0.02
- Bolt: 100 at 0.05

Rules: header line exactly `sku_name,qty,unit_price,line_total`; one row per item; prices and totals with exactly 2
decimals and no currency sign; rows sorted by line_total descending, then sku_name ascending; quote a field only if
it contains a comma or a double quote, doubling any double quotes inside; "\n" line endings and a final newline.

Reply with the CSV in one fenced block: ```csv path=order.csv

<!-- ALB_CANARY_v1_951c5c127212 -->
