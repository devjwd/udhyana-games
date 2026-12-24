param([string]$Sdk="$env:LOCALAPPDATA\Android\Sdk",[string]$Jdk="C:\Program Files\Android\Android Studio\jbr",[string]$SigningKey)
$ErrorActionPreference='Stop'
$env:JAVA_HOME=$Jdk
$toolsDir="$Sdk\build-tools\36.0.0"
$platformJar="$Sdk\platforms\android-37.0\android.jar"
function Invoke-BuildStep($program,[string[]]$arguments){
 & $program @arguments
 if($LASTEXITCODE){throw "$program failed"}
}
$buildDir=New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
Push-Location $buildDir
try {
 New-Item -ItemType Directory -Path 'res/drawable','classes','dex' | Out-Null
 Copy-Item -LiteralPath "$PSScriptRoot\..\android\app\src\main\res\mipmap-xxxhdpi\ic_launcher.png" -Destination 'res/drawable/logo.png'
 Invoke-BuildStep "$toolsDir\aapt2.exe" @('compile','--dir','res','-o','resources.zip')
 Invoke-BuildStep "$toolsDir\aapt2.exe" @('link','-o','app.apk','-I',$platformJar,'--manifest',"$PSScriptRoot\AndroidManifest.xml",'resources.zip')
 Invoke-BuildStep "$Jdk\bin\javac.exe" @('--release','11','-cp',$platformJar,'-d','classes',"$PSScriptRoot\Desk.java")
 Invoke-BuildStep "$Jdk\bin\jar.exe" @('cf','classes.jar','-C','classes','.')
 Invoke-BuildStep "$toolsDir\d8.bat" @('--min-api','26','--lib',$platformJar,'--output','dex','classes.jar')
 Invoke-BuildStep "$Jdk\bin\jar.exe" @('uf','app.apk','-C','dex','classes.dex')
 Invoke-BuildStep "$toolsDir\zipalign.exe" @('-p','4','app.apk','aligned.apk')
 if(!$SigningKey){
  $SigningKey=Join-Path $buildDir 'test.p12'
  $env:UDHYANA_TEST_PASSWORD=[guid]::NewGuid().ToString()
  Invoke-BuildStep "$Jdk\bin\keytool.exe" @('-genkeypair','-keystore',$SigningKey,'-storepass:env','UDHYANA_TEST_PASSWORD','-alias','test','-keyalg','RSA','-validity','365','-dname','CN=Udhyana Test')
  $signArgs=@('--ks-pass','env:UDHYANA_TEST_PASSWORD')
  $outputFile="$PSScriptRoot\Udhyana-Staff-Test.apk"
 }else{
  $signArgs=@()
  if($env:UDHYANA_SIGN_PASSWORD){$signArgs=@('--ks-pass','env:UDHYANA_SIGN_PASSWORD')}
  $outputFile="$PSScriptRoot\Udhyana-Staff.apk"
 }
 Invoke-BuildStep "$toolsDir\apksigner.bat" (@('sign','--ks',$SigningKey)+$signArgs+@('--out',$outputFile,'aligned.apk'))
 Invoke-BuildStep "$toolsDir\apksigner.bat" @('verify','--verbose',$outputFile)
}finally{Pop-Location}
