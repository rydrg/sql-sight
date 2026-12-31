; SQL Sight installer (Inno Setup 6). Build with: npm run installer
; Two setup types: "Install" (per user, no administrator rights, data in %LOCALAPPDATA%\SQLSight) and
; "Portable" (unpacked into a folder you choose, with a data folder beside the program).
; Upgrading never touches settings: in Install mode they are outside the program folder, and in Portable mode
; the data folder is never overwritten or removed.

#ifndef AppVersion
  #error Build this with npm run installer (it passes the version and folders).
#endif

[Setup]
AppId={{45D83975-692F-4E60-8A2C-580F7ADB12CF}
AppName=SQL Sight
AppVersion={#AppVersion}
AppPublisher=SQL Sight
AppPublisherURL=https://github.com/rydrg/sql-sight
DefaultDirName={autopf}\SQL Sight
DisableProgramGroupPage=yes
DisableDirPage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
LicenseFile={#LicenseFile}
SetupIconFile={#IconFile}
UninstallDisplayIcon={app}\SQLSight.exe
OutputDir={#OutputDir}
OutputBaseFilename=SQLSight-{#AppVersion}-setup
VersionInfoVersion={#NumericVersion}
VersionInfoProductName=SQL Sight
VersionInfoDescription=SQL Sight setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
DisableWelcomePage=no
; The pictures come from scripts/make-installer-images.ps1. Inno Setup uses the size closest to the screen scaling.
WizardImageFile=assets\banner-164x314.bmp,assets\banner-246x459.bmp,assets\banner-328x604.bmp
WizardSmallImageFile=assets\logo-55x58.bmp,assets\logo-83x87.bmp,assets\logo-110x116.bmp
CloseApplications=yes
RestartApplications=no
; Portable copies leave no trace in Windows: no uninstaller and no entry in Apps and features.
Uninstallable=not IsPortable
CreateUninstallRegKey=not IsPortable

[Messages]
WelcomeLabel2=This will install [name/ver] on your computer.%n%nSQL Sight is an open-source desktop app that runs read-only SQL on Oracle Fusion HCM through a BI Publisher report.%n%nClose other applications before you continue.
FinishedHeadingLabel=Installation Complete
FinishedLabel=SQL Sight has been installed on your computer.
FinishedLabelNoIcons=SQL Sight has been installed on your computer.

[InstallDelete]
; Older versions kept the app in this folder. It is in app.asar now.
Type: filesandordirs; Name: "{app}\resources\app"

[Files]
; The program. The packaging step's own data folder is never copied: it is what switches on portable mode.
Source: "{#SourceDir}\*"; DestDir: "{app}"; Excludes: "data\*"; Flags: recursesubdirs ignoreversion
; Portable mode: a data folder beside the program, left alone on upgrade and uninstall.
Source: "{#SourceDir}\data\README.txt"; DestDir: "{app}\data"; Flags: onlyifdoesntexist uninsneveruninstall; Check: IsPortable

[Dirs]
Name: "{app}\data"; Flags: uninsneveruninstall; Check: IsPortable

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked; Check: not IsPortable

[Icons]
Name: "{autoprograms}\SQL Sight"; Filename: "{app}\SQLSight.exe"; Check: not IsPortable
Name: "{autodesktop}\SQL Sight"; Filename: "{app}\SQLSight.exe"; Tasks: desktopicon; Check: not IsPortable

[Run]
Filename: "{app}\SQLSight.exe"; Description: "Launch SQL Sight"; Flags: nowait postinstall skipifsilent

[Code]
var
  ModePage: TWizardPage;
  InstallRadio, PortableRadio: TNewRadioButton;
  InstallDir: String;

{ True when setup was started with /MODE=portable, or the person chose Portable. }
function IsPortable: Boolean;
begin
  if PortableRadio = nil then
    Result := CompareText(ExpandConstant('{param:MODE|install}'), 'portable') = 0
  else
    Result := PortableRadio.Checked;
end;

{ A choice made of a bold radio button and a plain explanation under it. }
function AddChoice(const Title, Explanation: String; Top: Integer): TNewRadioButton;
var
  Note: TNewStaticText;
begin
  Result := TNewRadioButton.Create(ModePage);
  Result.Parent := ModePage.Surface;
  Result.Left := 0;
  Result.Top := Top;
  Result.Width := ModePage.SurfaceWidth;
  Result.Caption := Title;
  Result.Font.Style := [fsBold];
  Result.Font.Size := Result.Font.Size + 1;
  Note := TNewStaticText.Create(ModePage);
  Note.Parent := ModePage.Surface;
  Note.Left := ScaleX(20);
  Note.Top := Top + ScaleY(24);
  Note.Width := ModePage.SurfaceWidth - ScaleX(20);
  Note.AutoSize := False;
  Note.WordWrap := True;
  Note.Height := ScaleY(36);
  Note.Caption := Explanation;
end;

procedure InitializeWizard;
var
  Footnote: TNewStaticText;
begin
  InstallDir := '';
  ModePage := CreateCustomPage(wpLicense, 'Setup type', 'Choose how to install SQL Sight.');
  InstallRadio := AddChoice('Standard (Recommended)',
    'Installs to Windows with Start Menu shortcuts and an uninstaller. Settings are saved in %LOCALAPPDATA%.', ScaleY(16));
  PortableRadio := AddChoice('Portable',
    'Copies the program and its settings to one folder. You can move or delete the folder.', ScaleY(100));
  Footnote := TNewStaticText.Create(ModePage);
  Footnote.Parent := ModePage.Surface;
  Footnote.Left := 0;
  Footnote.Top := ModePage.SurfaceHeight - ScaleY(18);
  Footnote.Caption := 'To update SQL Sight, run Setup again.';
  if CompareText(ExpandConstant('{param:MODE|install}'), 'portable') = 0 then
    PortableRadio.Checked := True
  else
    InstallRadio.Checked := True;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  { A folder given on the command line (/DIR=) is never changed. }
  if (CurPageID = wpSelectDir) and (ExpandConstant('{param:DIR|}') = '') then
  begin
    if InstallDir = '' then InstallDir := WizardForm.DirEdit.Text;
    { Portable copies start in Documents, installs in the usual per-user programs folder. }
    if IsPortable and (WizardForm.DirEdit.Text = InstallDir) then
      WizardForm.DirEdit.Text := ExpandConstant('{userdocs}\SQL Sight Portable');
    if (not IsPortable) and (WizardForm.DirEdit.Text = ExpandConstant('{userdocs}\SQL Sight Portable')) then
      WizardForm.DirEdit.Text := InstallDir;
  end;
  if (CurPageID = wpFinished) and IsPortable then
    WizardForm.FinishedLabel.Caption := 'SQL Sight has been extracted to the folder you chose.' + #13#10#13#10 + SetupMessage(msgClickFinish);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  { An install into a folder that already has a data folder would run as a portable copy. Say so. }
  if (CurPageID = wpSelectDir) and (not IsPortable) and DirExists(WizardDirValue + '\data') then
    { A silent install continues: nobody can answer. }
    Result := SuppressibleMsgBox('This folder contains a portable copy of SQL Sight. ' +
      'If you install here, SQL Sight uses the settings in this folder.' + #13#10#13#10 +
      'Do you want to install here?', mbConfirmation, MB_YESNO, IDYES) = IDYES;
end;

{ The value of /NAME=value on the command line, or empty. Read directly because the uninstaller does not support bare switches in constants. }
function CmdValue(const Name: String): String;
var
  I: Integer;
  P: String;
begin
  Result := '';
  for I := 1 to ParamCount do
  begin
    P := ParamStr(I);
    if CompareText(Copy(P, 1, Length(Name) + 2), '/' + Name + '=') = 0 then
    begin
      Result := Copy(P, Length(Name) + 3, MaxInt);
      Exit;
    end;
  end;
end;

{ True when the bare switch /NAME is on the command line. }
function CmdSwitch(const Name: String): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do
    if CompareText(ParamStr(I), '/' + Name) = 0 then Result := True;
end;

{ Where the app keeps its files in Install mode. /DATADIR=... overrides it (for scripted removals and tests). }
function DataFolder: String;
begin
  Result := CmdValue('DATADIR');
  if Result = '' then Result := ExpandConstant('{localappdata}\SQLSight');
end;

{ The autosave folder that the person chose in Settings, or empty for the usual one inside the data folder. Read from settings.json. }
function OtherAutosaveFolder: String;
var
  Lines: TArrayOfString;
  I, P: Integer;
  Line: String;
begin
  Result := '';
  if not LoadStringsFromFile(DataFolder + '\settings.json', Lines) then Exit;
  for I := 0 to GetArrayLength(Lines) - 1 do
  begin
    Line := Lines[I];
    P := Pos('"autosaveFolder": "', Line);
    if P = 0 then Continue;
    Line := Copy(Line, P + 19, MaxInt);
    P := Pos('"', Line);
    if P = 0 then Exit;
    Result := Copy(Line, 1, P - 1);
    StringChangeEx(Result, '\\', '\', True);
    Exit;
  end;
end;

{ Ask the app to delete the passwords of its environments. False when one is left, or when the app did not start. }
function ForgetPasswords: Boolean;
var
  ResultCode: Integer;
begin
  Result := Exec(ExpandConstant('{app}\SQLSight.exe'), '--forget-saved-passwords --data-dir "' + DataFolder + '"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Remove: Boolean;
  Autosave: String;
begin
  if CurUninstallStep <> usUninstall then Exit;
  if not DirExists(DataFolder) then Exit;
  if UninstallSilent then
    { A silent removal keeps your files unless it is asked to delete them: /DELETEDATA }
    Remove := CmdSwitch('DELETEDATA')
  else
    { No is the default button: deleted text cannot come back. }
    Remove := MsgBox('Do you also want to delete your settings, query history, unsaved text and saved passwords?' + #13#10#13#10 +
      'Your .sql files and exports stay. You cannot undo this.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
  if not Remove then Exit;
  { The list of environments is necessary to find the passwords, so the folder stays when a password is left. }
  if not ForgetPasswords then
  begin
    Log('Passwords are left in Windows Credential Manager. The data folder is kept.');
    if not UninstallSilent then
      MsgBox('SQL Sight could not delete all its saved passwords. Your data folder is not deleted:' + #13#10 + DataFolder + #13#10#13#10 +
        'Open Windows Credential Manager and delete the entries that end with ".SQLSight". Then delete the folder.', mbError, MB_OK);
    Exit;
  end;
  Autosave := OtherAutosaveFolder;
  DelTree(DataFolder, True, True, True);
  { Older versions kept the files of the browser engine here. Left alone when a data folder was named with /DATADIR. }
  if CmdValue('DATADIR') = '' then
    DelTree(ExpandConstant('{userappdata}\sql-sight'), True, True, True);
  if Autosave <> '' then
  begin
    Log('The autosave folder is not deleted: ' + Autosave);
    if (not UninstallSilent) and DirExists(Autosave) then
      MsgBox('You chose a different folder for autosaved text. It is not deleted:' + #13#10 + Autosave, mbInformation, MB_OK);
  end;
end;
