# Project instructions

## Feature approval

- Before starting each feature, describe the proposed behavior and the first test you plan to write.
- Wait for the user's explicit approval before writing tests or implementation code for that feature. Ask again before starting the next feature.

## Red–Green–Refactor

1. **Red** — Write one test for the next piece of behavior. Run it and confirm it fails for the expected reason.
2. **Green** — Write the minimum code needed to pass the test. Run the tests to verify the change.
3. **Refactor** — Improve the code and tests as needed without changing behavior. Run the tests again to confirm they still pass.

## API calls

- Make only the API calls needed to complete the approved work. Reuse results where possible and avoid duplicate requests.
