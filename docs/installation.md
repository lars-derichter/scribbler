# Installation

Scribbler is an extension: an add-on for VS Code, a free text editor by
Microsoft for macOS, Windows and Linux. You install VS Code first and Scribbler
inside it second. Two other free programs are optional: git for save points, and
pandoc to turn your manuscript into a Word document, an EPUB or a PDF.

Never used VS Code? Follow the steps in order. VS Code is built for programmers,
but you won't need to write any code: Scribbler adds the outline, and the rest
of the screen is a plain text editor.

## Install VS Code

Scribbler needs VS Code 1.140 or newer. Any copy you download today is new
enough, and VS Code keeps itself up to date.

### On a Mac

1. Download VS Code for macOS from
   [code.visualstudio.com/download](https://code.visualstudio.com/download).
2. Open the downloaded `.dmg` file.
3. Drag **Visual Studio Code** into the **Applications** folder.
4. Open VS Code from the Applications folder by double-clicking its icon.
5. To keep it in the Dock, Control-click its icon in the Dock and choose
   **Options > Keep in Dock**.

Microsoft's [setup page for macOS](https://code.visualstudio.com/docs/setup/mac)
covers the details.

### On Windows

1. Download the **User Installer** for Windows from
   [code.visualstudio.com/download](https://code.visualstudio.com/download). It
   doesn't need administrator rights.
2. Run the downloaded file and click through the installer. The default choices
   are fine.
3. Start VS Code from the Start menu.

Microsoft's
[setup page for Windows](https://code.visualstudio.com/docs/setup/windows)
covers the details.

Scribbler has not been tested on Windows yet. It should work, but if something
goes wrong, please
[report it](https://github.com/lars-derichter/scribbler/issues).

### On Linux

Download the `.deb` package (Debian, Ubuntu) or the `.rpm` package (Fedora,
openSUSE) from
[code.visualstudio.com/download](https://code.visualstudio.com/download) and
install it with your software centre, or from a terminal:

- `.deb`: `sudo apt install ./<file>.deb`
- `.rpm`: `sudo dnf install <file>.rpm`

VS Code is also available as a Snap: `sudo snap install --classic code`.
Microsoft's
[setup page for Linux](https://code.visualstudio.com/docs/setup/linux) lists
every option.

### Or use VSCodium

[VSCodium](https://vscodium.com/) is the same editor, built from the same source
code, without Microsoft's branding and with telemetry switched off. It gets its
extensions from
[Open VSX](https://open-vsx.org/extension/lars-derichter/scribbler) instead of
Microsoft's Marketplace, and Scribbler is there under the same name. Its website
lists the installers for each system. The rest of this guide works the same in
VSCodium.

Other editors built on VS Code may also find Scribbler on Open VSX. They need to
be based on VS Code 1.140 or newer, and Scribbler is tested in VS Code only.

## Install Scribbler

1. Open VS Code.
2. Open the **Extensions** view: click the Extensions icon in the activity bar,
   the row of icons along the left edge of the window (four small squares), or
   press Cmd+Shift+X (Ctrl+Shift+X on Windows and Linux).
3. Type **Scribbler** in the search box at the top.
4. Click **Scribbler** by **Lars De Richter** in the results.
5. Click **Install**.
6. VS Code asks whether you trust the publisher, because this is your first
   extension by Lars De Richter. Confirm to go on.

A Scribbler icon, a typewriter S, now appears in the activity bar. That is where
your outline will live.

You can also start from the
[Marketplace page](https://marketplace.visualstudio.com/items?itemName=lars-derichter.scribbler)
in your browser: its **Install** button opens VS Code and installs Scribbler
there.

VS Code updates its extensions by itself, so new versions of Scribbler arrive
without you doing anything.

### From a VSIX file

Every
[GitHub release](https://github.com/lars-derichter/scribbler/releases/latest)
also carries Scribbler as a VSIX file, for a computer without access to the
Marketplace:

1. Download `scribbler-<version>.vsix` from the latest release.
2. In VS Code, open the Extensions view, click its `…` menu and choose **Install
   from VSIX…**, or run **Extensions: Install from VSIX…** from the Command
   Palette, and pick the file.

From a terminal: `code --install-extension scribbler-<version>.vsix`. An
extension installed this way doesn't update itself: install the next VSIX when
it comes out.

## Find your way around VS Code

The rest of the documentation names a handful of parts of the VS Code window:

- **Activity bar**: the row of icons along the left edge. Each icon opens a view
  in the sidebar next to it: the Explorer, Search, Extensions, Scribbler. Click
  an icon again to hide the sidebar.
- **Sidebar**: the column next to the activity bar that shows the open view.
  Scribbler's sidebar holds the outline, the Inspector, Review and Save Points.
- **Explorer**: the view with the files and folders of the open folder. You
  rarely need it with Scribbler, but it shows the files behind your scribbles.
- **Editor**: the large area on the right, where you write. Each file opens in a
  tab, as in a browser.
- **Panel**: an area that opens below the editor, with **Problems** (where
  Scribbler reports errors in `scribbler.yaml`) and the **Terminal**.
- **Status bar**: the strip along the bottom edge. Scribbler shows the word
  count there.
- **Command Palette**: press Cmd+Shift+P (Ctrl+Shift+P on Windows and Linux) and
  type part of a command's name. Every Scribbler command is there, starting with
  `Scribbler:`. When the documentation says "run **Scribbler: Create
  Project…**", it means: open the Command Palette, type "create project" and
  press Enter.

### Open a folder

VS Code works on a folder: everything in it belongs to the project. Choose
**File > Open Folder…**, pick the folder (or make a new one in the dialog) and
click **Open**.

The first time you open a folder, VS Code may ask whether you trust the authors
of the files in it, or open it in Restricted Mode with a banner at the top of
the window. Your own writing folder is safe to trust: answer that you trust the
authors, or click **Manage** in the banner and then **Trust**. In Restricted
Mode, Scribbler can't make save points, run pandoc or read a reviewed Word file
back.

### Save your work

VS Code doesn't save by itself. A dot on a tab means it has unsaved changes:
press Cmd+S (Ctrl+S on Windows and Linux) to save. Or choose **File > Auto
Save** once, and VS Code saves every change by itself from then on.

## Optional: git, for save points

[Save points](git-save-points.md) keep every version of your project, so you can
go back to an earlier one. Scribbler uses git for this, a free program that
programmers use to track their code. You never have to type a git command, but
git has to be on your computer.

The official [git installation page](https://git-scm.com/downloads) has
step-by-step instructions for each system:

- **macOS**: git comes with Apple's Xcode Command Line Tools. Open the Terminal
  app and run `xcode-select --install`.
- **Windows**: download and run the **Git for Windows** installer. Its default
  choices are fine.
- **Linux**: install the `git` package with your package manager, for example
  `sudo apt install git` or `sudo dnf install git`.

Quit and reopen VS Code after installing, so it finds git. The first time you
make a save point, Scribbler asks for the name and email to put on it.

## Optional: pandoc, for Word, EPUB and PDF

Scribbler [exports](export-and-pandoc.md) your manuscript as one markdown file.
To turn that into a Word document, an EPUB or a PDF, Scribbler hands it to
pandoc, a free converter. Install it from the official
[pandoc installation page](https://pandoc.org/installing.html), which has an
installer for macOS and Windows and instructions for Linux.

A PDF needs one more program, LaTeX, which pandoc uses to lay out the pages. It
is large, so skip it unless you want PDFs. The
[pandoc installation page](https://pandoc.org/installing.html) recommends a
LaTeX for each system: [MiKTeX](https://miktex.org/) on Windows, BasicTeX or
TinyTeX on macOS (the full MacTeX takes about four gigabytes), and TeX Live from
your package manager on Linux.

Quit and reopen VS Code after installing. To check that pandoc is there, choose
**Terminal > New Terminal** in VS Code and run `pandoc --version`: it should
print a version number.

## Next

Open the folder for your project and read [Getting started](getting-started.md),
or follow the walkthrough on VS Code's Welcome page: run **Welcome: Open
Walkthrough…** from the Command Palette and pick **Get Started with Scribbler**.
