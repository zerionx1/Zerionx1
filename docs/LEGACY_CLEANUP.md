# Legacy cleanup

Removed 23 retired standalone stylesheets from src/app and src/styles, 10 obsolete manual phase-patch installers that can reintroduce old overrides, and 25 historical duplicate backup files. All remain recoverable from Git history at d7ecb4fd199612fb21925e1d6d7d5be88b99b645.

The active entrypoint src/app/globals.css and all ten terminal CSS modules are retained. Application features, broker integrations, migrations, tests, documentation, and Git history remain intact. Historical readmes may still mention retired installers; they are archival instructions, not current deployment steps.

The CI reference guard verifies that no active application, maintenance script or workflow refers to these retired paths; normal build/browser checks remain required.

## Retired styles and installers
- src/app/agent-finalization.css
- src/app/home-luxury-fix.css
- src/app/payment-upgrade-flow.css
- src/app/phase-14-live.css
- src/app/phase-15-ai.css
- src/app/phase-16-billing.css
- src/app/phase-17-cms.css
- src/app/phase-18-pro-max.css
- src/app/phase-19-fno.css
- src/app/phase-2.css
- src/app/phase4-chart-flow.css
- src/app/referral-final.css
- src/app/trading-workflow-final.css
- src/app/trading-workspace-v2.css
- src/app/zerion-final-four.css
- src/app/zerion-four-color-lock.css
- src/app/zerion-repair-v3.css
- src/app/zerion-strict-four.css
- src/app/zerion-v4-completion.css
- src/styles/repair-pack4-chart.css
- src/styles/repair-pack4-final-ui.css
- src/styles/repair-pack4-notifications.css
- src/styles/zerion-final-integrated.css
- APPLY_FINAL_PREPUSH_FIXES.sh
- APPLY_PHASE_11.sh
- APPLY_PHASE_12.sh
- APPLY_PHASE_13.sh
- APPLY_PHASE_14.sh
- APPLY_PHASE_15.sh
- APPLY_PHASE_16.sh
- APPLY_PHASE_17.sh
- APPLY_PHASE_18.sh
- APPLY_PHASE_19.sh
