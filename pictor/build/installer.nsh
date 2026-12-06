; Pictor installer additions (electron-builder includes this file automatically).
;
; Goal: running a new "Pictor Setup x.y.z.exe" replaces whatever Pictor is
; already installed, so there is no need to uninstall the old version first.
;
; electron-builder already removes an older copy that was installed the same
; way ("Only for me" or "Anyone who uses this computer"), even in another
; folder. This adds the cases it misses:
;   - Pictor is open from any folder: it is closed (after asking) so no file
;     stays locked.
;   - The old copy was installed for everyone and the new one only for me:
;     the old one is removed too, so two Pictors never stay side by side.
; Settings, history and favorites in %APPDATA%\Pictor are always kept.
;
; Only macros live here: the uninstaller build includes this file as well and
; electron-builder treats unused functions as errors.

!macro pictorCloseRunningApp
  nsExec::ExecToStack '"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /I /C:"${APP_EXECUTABLE_FILENAME}"'
  Pop $0
  Pop $1
  ${If} $0 == 0
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Pictor is open. It will be closed to install the new version.$\r$\n$\r$\nSave your work in Pictor first, then click OK." /SD IDOK IDOK +2
    Quit
    nsExec::Exec '"$SYSDIR\taskkill.exe" /F /T /IM "${APP_EXECUTABLE_FILENAME}"'
    Pop $0
    Sleep 1500
  ${EndIf}
!macroend

; Silently runs the uninstaller of a Pictor registered under ROOT
; (HKEY_CURRENT_USER or HKEY_LOCAL_MACHINE), keeping the app data.
!macro pictorUninstallFrom ROOT MODE
  ReadRegStr $R0 ${ROOT} "${UNINSTALL_REGISTRY_KEY}" "UninstallString"
  ${If} $R0 != ""
    Push $R0
    Call GetInQuotes
    Pop $R2
    ReadRegStr $R1 ${ROOT} "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    ${If} $R1 == ""
      Push $R2
      Call GetFileParent
      Pop $R1
    ${EndIf}
    ${If} ${FileExists} "$R2"
      DetailPrint "Removing the previous version of Pictor from $R1"
      InitPluginsDir
      CopyFiles /SILENT "$R2" "$PLUGINSDIR\pictor-old-uninstaller.exe"
      ExecWait '"$PLUGINSDIR\pictor-old-uninstaller.exe" /S /KEEP_APP_DATA ${MODE} --updated _?=$R1' $R3
      Delete "$PLUGINSDIR\pictor-old-uninstaller.exe"
    ${EndIf}
  ${EndIf}
!macroend

; Runs right before the files are copied, after the user has chosen
; "Only for me / Anyone" and the folder. It shows no page of its own.
!macro customPageAfterChangeDir
  Page custom pictorReplaceOldVersion

  Function pictorReplaceOldVersion
    !insertmacro pictorCloseRunningApp
    ${If} $installMode == "CurrentUser"
      !insertmacro pictorUninstallFrom HKEY_LOCAL_MACHINE "/allusers"
    ${EndIf}
  FunctionEnd
!macroend
