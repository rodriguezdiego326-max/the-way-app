# Build 220 Edge validation runner correction

Run 47677343197 did not reach typechecking: Deno detected the repository's Node package.json and expected the LiveKit server SDK in node_modules. Enable Deno's automatic npm dependency resolution explicitly for both check and test, and pin the runner to the observed Deno 2.9.8. This is CI-only configuration; runtime function source, provider SDK pin, authorization and production environment are unchanged. No backend deployment until the Deno check/test and integrated regressions pass. Existing church encoder settings must not be re-provisioned.
