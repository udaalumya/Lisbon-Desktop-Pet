; Custom NSIS hooks for Lisbon Desktop Pet
; - Ensures install folder is writable before extracting files
; - Avoids overwriting unrelated non-empty folders (offers \Lisbon subfolder)
; - Replaces default RMDir /r with customRemoveFiles so data\, models\, tools\,
;   .cache\, assets\voices\, and any user files are NEVER deleted on upgrade or uninstall

!macro customPageAfterChangeDir
  Page custom checkCustomDir
  Function checkCustomDir
    IfFileExists "$INSTDIR\Lisbon.exe" checkWritable 0
    IfFileExists "$INSTDIR\*.*" 0 checkWritable
      MessageBox MB_YESNO|MB_ICONEXCLAMATION "The folder '$INSTDIR' is not empty. Install into '$INSTDIR\Lisbon' instead so existing files are not touched?" /SD IDYES IDNO checkWritable
        StrCpy "$INSTDIR" "$INSTDIR\Lisbon"

    checkWritable:
    ClearErrors
    CreateDirectory "$INSTDIR"
    FileOpen $0 "$INSTDIR\.lisbon-write-test" w
    IfErrors 0 writeOk
      MessageBox MB_OK|MB_ICONSTOP "Cannot write to '$INSTDIR'. Please choose a writable folder." /SD IDOK
      Abort
    writeOk:
    FileClose $0
    Delete "$INSTDIR\.lisbon-write-test"
  FunctionEnd
!macroend

!macro customRemoveFiles
  ; Only remove Lisbon's own installed binaries/resources, never data\, models\, tools\, or user files
  SetOutPath $TEMP
  Delete "$INSTDIR\Lisbon.exe"
  Delete "$INSTDIR\Uninstall Lisbon.exe"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\*.dat"
  Delete "$INSTDIR\*.json"
  Delete "$INSTDIR\LICENSE*.txt"
  Delete "$INSTDIR\LICENSES*.html"
  RMDir /r "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources"
  RMDir "$INSTDIR"
!macroend
