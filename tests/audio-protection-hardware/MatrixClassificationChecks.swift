import Foundation
@main
struct MatrixClassificationChecks {
    static func main() {
        let cases: [(Any?, MatrixCell)] = [
            (nil,.missing), ("NSFileProtectionComplete",.complete), ("NSFileProtectionNone",.weakerKnown),
            ("NSFileProtectionCompleteUnlessOpen",.weakerKnown), ("NSFileProtectionCompleteUntilFirstUserAuthentication",.weakerKnown),
            ("unexpected",.unknown), (42,.nonString), ("",.unknown), ("nsfileprotectioncomplete",.unknown)]
        for (input,expected) in cases { precondition(MatrixCell.legacy(input) == expected) }
        precondition(MatrixCell.typed(nil, completeRaw: "typedA", weakerRaw: ["typedC"]) == .missing)
        precondition(MatrixCell.typed("typedA", completeRaw: "typedA", weakerRaw: ["typedC"]) == .complete)
        precondition(MatrixCell.typed("typedC", completeRaw: "typedA", weakerRaw: ["typedC"]) == .weakerKnown)
        precondition(MatrixCell.typed("NSFileProtectionComplete", completeRaw: "typedA", weakerRaw: ["typedC"]) == .unknown)
        precondition(MatrixAction.classify(CocoaError(.fileWriteNoPermission)) == .cocoa)
        precondition(MatrixAction.classify(NSError(domain:NSPOSIXErrorDomain,code:13)) == .posix)
        precondition(MatrixAction.classify(NSError(domain:"synthetic",code:1)) == .other)
        let row = MatrixRow(id:"D1",create:.ok,setProtection:.ok,legacy:.missing,url:.missing,setBackup:.ok,backup:"excluded",bytes:"n/a")
        precondition(row.line == "D1 | ok / ok | missing / missing | ok / excluded | n/a")
        print("MATRIX_CLASSIFICATION_PASS 17 checks — diagnostic categorization only, no protection enforcement")
    }
}
