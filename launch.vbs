' SPDX-License-Identifier: GPL-3.0-only

Option Explicit
Dim sh, fs, root, node, code, quote
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
root = fs.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = root
quote = Chr(34)
node = WScript.Arguments(0)
Do While fs.FileExists(root & "\runtime\enabled")
  code = sh.Run(quote & node & quote & " main.mjs", 0, True)
  If code = 0 Then Exit Do
  WScript.Sleep 15000
Loop
