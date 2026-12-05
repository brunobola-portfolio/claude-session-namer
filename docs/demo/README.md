# Recording the README demo

`docs/assets/demo.gif` is a real Claude Code session recorded with
[VHS](https://github.com/charmbracelet/vhs). To record it again, for example
after a Claude Code UI change:

1. Make a throwaway repository named `webapp` (`git init D:\demo\webapp`)
   and trust it once in Claude Code.
2. Save `{"statusLine":{"type":"command","command":"exit 0"},"spinnerTipsEnabled":false}`
   as `D:\demo\demo-settings.json`. It hides your own status line for the
   recording only.
3. Run `vhs demo.tape`. It starts `claude` with `--permission-mode default
   --strict-mcp-config` and that settings file, dismisses startup dialogs, types
   one prompt and records about 12 seconds.
4. Hide account details. Claude Code shows rotating notices (usage limits,
   referral offers) and the plan name. `redact.py` paints them over frame by
   frame; check the coordinates still match the new UI before using it:

   ```
   ffmpeg -i demo.gif raw/%04d.png
   python redact.py raw out
   ffmpeg -framerate 25 -i out/%04d.png -vf "split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" -loop 0 demo.gif
   ```

5. Check every second of the result for usernames, paths, emails, usage
   numbers or plan names before committing. Keep the GIF under about 1 MB.

The topic in the title is written by the model, so it can differ between
recordings ("Safari login loop" in the current one).
