// Only compiled on the isolated qualification branch.
#if SOLAPATH_ISOLATED_ASK_FIXTURE
#if !os(iOS) || !DEBUG || !canImport(FoundationModels)
#error("Explicit fixture build must compile the iOS DEBUG FoundationModels path")
#endif
#endif
