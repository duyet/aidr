---

name: aidr-content-review-verify
description: Use after propose_fix or apply_fix while reviewing an AI;DR edition. A rejected proposal is the failure. Do not run the web test suite or deploy.
---

# aidr-content-review-verify

1. After `propose_fix`, a rejected response is the verification failure. Do not apply it.
2. After `apply_fix`, call `get_story` and confirm the field matches the text you sent.
3. Do not run the web test suite. Do not deploy.
