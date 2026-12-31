## Summary

<!-- Briefly describe what this PR adds or fixes. -->

## Type of change

- [ ] New board / module / sensor / relay (`hardware/boards/` or `hardware/modules/`)
- [ ] Firmware catalog update (`data/hub-store.json` or `src/data/catalog.ts`)
- [ ] Studio feature / bug fix / Live Data Debugger improvement
- [ ] Documentation / templates / tests

## Hardware safety & accuracy checklist *(if touching `hardware/`)*

- [ ] Official HTTPS `datasheetUrl` and `referenceUrl` / `pinoutRefUrl` included
- [ ] 3.3V-only chips set `"fiveVoltTolerant": false` and warn against 5V
- [ ] 5V logic outputs (e.g., HC-SR04 `ECHO`) are flagged and include a divider warning
- [ ] Relay modules include an AC mains safety warning
- [ ] File ID is lowercase kebab-case and matches filename (`<id>.json`)

## Verification

- [ ] `npm run lint` passes
- [ ] `npm test` passes
- [ ] `npm run validate:submissions` passes
- [ ] `npm run build` passes
- [ ] Screenshots attached *(if UI changed)*
