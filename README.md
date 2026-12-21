# SOLAPATH private verification adapter qualification

Disposable synthetic test branch only. No hosted database calls, no Apple calls, no
client routes or credentials, no production configuration, no release authority.
The verifier and Apple API clients in tests are fake injected dependencies, not
the real signed-data verification SDK. The scope is to connect the shape of the
trusted normalized response to the already qualified operator in a disposable
schema, with explicit signed false retry and no inferred grace. The SQL writer
runs only in the local named test database. Actual Apple verification and any
live isolated deployment require separate qualification and authorization.
The old six gaps are deliberately preserved. Only the most recent fully
verified ordinary successor is eligible in the synthetic scenario, not the
elapsed successors. A transport failure is reported as unverified, never retried.
