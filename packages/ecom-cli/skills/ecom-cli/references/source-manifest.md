# Item ROI reference provenance

The item performance route uses the live field and date catalogs and validates the returned columns and period labels. Use the planning ledger for verification scope and known limits for each revision.

Coverage: sufficient for daily item ROI retrieval through the four declared commands. Live retention, account permissions, and the set of returned products depend on the platform. Runtime verification covers macOS Ecom Dev for this workflow.

Source classes: W / U / E / A (reference, user-confirmed, verified execution, proposed).

- W (traceable reference): the platform report form and the bundled Ecom CLI command contracts, supported by the established tbcli report-generation method.
- U (confirmed scope): item IDs are optional for all-product runs. The Agent coordinates separate CLI stages in the selected Ecom container.
- E (verification): native macOS Dev completed the four-stage flow for a seven-day range, and the decoded row count matched the platform count.

Recompile this topic when the command contract, date grain, report generation boundary, or verification evidence changes. Keep test account and run data outside the distributed Skill.
