# Platform interface

- Preserve Ebru’s existing design and interactions. Limit visual changes to the requested screens and states.
- For indeterminate loading, use Ebru’s circular spinner centered in the screen, card, or row being loaded. Render it in place of that region’s content. A busy button keeps its dimensions and replaces its label with the spinner until the action ends.
- Use linear bars for measured values such as upload completion and workload. A workload track represents an even share at 100% and extends only when the displayed data exceeds it.
- Give action buttons the full width of their available space. Related actions share a row evenly when their labels fit on one line and stack at narrower widths. Check both English and Arabic.
- Verify the changes on the project’s configured CI or preview environment. Work through MCP, CLI, and authorized APIs.
