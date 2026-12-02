# First install of the Ecom browser

Use the managed CLI entry with `browser install --yes --json` after the user requests installation. The command works before a browser is installed. It selects the platform npm `latest` for native Apple Silicon macOS or Windows x64, verifies the release, installs it and tries to start it. Poll the active shell session while the download or installer is still running.

- `installed-ready` with `connectionVerified=true` confirms the new browser answered a local request. Report the browser version and installation path.
- `installed-launch-pending` means the application files were installed. Use the exact returned application path and let the user respond to any visible operating-system prompts. Run `doctor --json` after launch to verify the browser connection.
- `already-installed` preserves the existing installation. Use the existing application and verify with `doctor --json` when the user also wants to start using it. Browser updates use Ecom's own update UI.
- If Windows reports `BROWSER_INSTALL_OUTCOME_UNKNOWN`, inspect the installer and destination before retrying. For other errors, use the structured code and recovery details.
