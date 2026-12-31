
## Which file, and how to open it

| System | File |
| --- | --- |
| Linux, 64 bits | `Kinquiria-…-x86_64.AppImage` |
| Windows, 64 bits | `Kinquiria-…-x64.exe` |
| macOS, Apple processor (M1 and later) | `Kinquiria-…-arm64.dmg` |
| macOS, Intel processor | `Kinquiria-…-x64.dmg`, from version 0.1.1 |

Kinquiria is made and tested on Linux. The AppImage of each version is started on a clean system before it is published. The
packages for Windows and macOS are built from the same code, and nobody has used them for real work yet.

**Linux.** Allow the file to run (`chmod +x Kinquiria-*.AppImage`) and open it. An AppImage needs no signature.

**Windows and macOS warn you, and this is why.** Both systems trust a program when its maker has paid for a certificate and
signed the program with it. Kinquiria has no such certificate yet (#213), so both say that they do not know who made it. The
warning is about who signed the file, not about what is in it. `SHA256SUMS.txt` lets you check that your file is the one
published here: `sha256sum -c SHA256SUMS.txt --ignore-missing` on Linux, `shasum -a 256 <file>` on macOS,
`Get-FileHash <file>` in PowerShell.

- **Windows.** A blue window says "Windows protected your PC". Press "More info", then "Run anyway". The installer is for
  your account alone and asks for no administrator password.
- **macOS.** Drag Kinquiria to Applications and open it. macOS refuses, and says that it cannot check the application or that
  it is damaged. Open System Settings, "Privacy & Security", and press "Open Anyway" in the line about Kinquiria. If that
  line is not there, type `xattr -dr com.apple.quarantine /Applications/Kinquiria.app` in Terminal and open it again.

Commands that the agent asks for run isolated on Linux only; on Windows and macOS they are refused.

The same in Spanish and Portuguese, with the first steps: <https://kinquiria.vercel.app/download>.
