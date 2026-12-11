# Xiaohongshu research

Use the selected Ecom instance's native browser session. Run the commands through the Skill-owned Ecom CLI entry. Replace `$INSTANCE`, `$CONTAINER`, and `$NOTE_URL` with actual values. Select a Xiaohongshu container by its stable ID from `containers list` and verify its platform with `containers inspect`.

```sh
ecom-cli doctor --instance "$INSTANCE" --json
ecom-cli xhs auth status --instance "$INSTANCE" --container "$CONTAINER" --json
ecom-cli xhs search --instance "$INSTANCE" --container "$CONTAINER" \
  --keyword 午睡枕 --via page --pages 2 --json
ecom-cli xhs note get --instance "$INSTANCE" --container "$CONTAINER" \
  --url "$NOTE_URL" --comments none --json
```

`doctor` reports `xhsResearchProtocol: 1` on a compatible desktop build. The search result contains `keyword`, `items`, `pagination`, and the pinned `instance` and `container`. Prefer `items[].accessUrl` for note lookup when available and keep that link local. `items[].url` is the canonical public address. `pagination.pages` are the pages actually returned and `pagination.hasMore` is the latest platform flag. Older desktop builds with `xhsPageSearchProtocol: 1` return a limited DOM result with `hasMore: null`; native filters and reliable link handoff require the research protocol.

Use `xhs search --help --json` for the live list of filters. `--start-page` loads earlier pages in sequence and returns the requested range. `--pages` is the maximum to return. Search pages contain up to 20 cards and the requested range can end at page 40. Add `--output NEW.xlsx` for a workbook with notes and a search summary. Geographic filters depend on the current site's location permission and browser signals.

`xhs note get` accepts `--url` or `--id`. An ID checks recent search links in the same instance's profile and container. A short share URL is resolved only when it points directly to a supported note. The result includes `noteId`, `note.title`, `note.description`, `note.images` in platform order, `note.coverUrl`, and `note.video` with duration, dimensions, and direct URL when supplied. Available dynamic-photo streams are associated with their image index. `rawNote` preserves the site's fields with credential fields redacted. Video URLs are inputs for downstream media processing and can expire.

The default `--comments all` reads the web-visible comment list and reply threads. Check `completeness.topLevelPaginationEnded` and `completeness.pendingReplyThreads` before reporting complete comments. `--comments none` skips comment pagination and is appropriate for style research that only needs the note and its assets. Use `--output NEW.json --download-media` to save direct CDN assets in the adjacent `.media` directory. The result records per-file status, bytes, and SHA-256. A failed download or interrupted comment traversal preserves the note and any completed data with `complete: false` and a nonzero exit status.

When `xhs auth status` reports `login_required`, `verification_required`, or `access_restricted`, review the actual site. `xhs browser open` opens the storefront in the same container for manual login or verification. Run `xhs auth status` again after the user finishes. `CONTAINER_NOT_FOUND` and `XHS_CONTAINER_REQUIRED` require another container selection. `BROWSER_UPGRADE_REQUIRED` identifies a missing desktop protocol. Preserve a partial export and use a new path when retrying. The caller owns research interpretation and style selection.
