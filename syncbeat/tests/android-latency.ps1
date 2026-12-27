# Compare first-byte latency without a device or any real network traffic.
# Dependencies are the same OkHttp, Okio and Kotlin jars as the Android build.
# To compare against 2.9.0, pass -Baseline and -SourceDir pointing to its Java package.
param(
    [string] $SourceDir = "$PSScriptRoot/../mobile/android/app/src/main/java/com/syncbeat/app",
    [string] $GradleCache = "$env:USERPROFILE/.gradle/caches",
    [switch] $Baseline
)
$ErrorActionPreference = 'Stop'
$work = Join-Path ([System.IO.Path]::GetTempPath()) ("syncbeat-bench-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
$dependencies = @('com.squareup.okhttp3/okhttp/4.12.0', 'com.squareup.okio/okio-jvm/3.6.0', 'org.jetbrains.kotlin/kotlin-stdlib/2.2.10')
$classpath = ($dependencies | ForEach-Object {
    (Get-ChildItem "$GradleCache/modules-2/files-2.1/$_" -Recurse -Filter '*.jar' | Select-Object -First 1).FullName
}) -join ';'

# Type shims only. Production source handles requests, cancellation, caching and reads.
$stubs=@{
'Uri'='package android.net; public class Uri {String value; public static Uri parse(String s){ Uri u=new Uri(); u.value=s; return u;} public String toString(){return value;}}'
'DataSpec'='package androidx.media3.datasource; public class DataSpec { public android.net.Uri uri; public long position=0,length=-1; public DataSpec(android.net.Uri u){uri=u;} }'
'UnstableApi'='package androidx.media3.common.util; public @interface UnstableApi {}'
'Nullable'='package androidx.annotation; public @interface Nullable {}'
'TransferListener'='package androidx.media3.datasource; public interface TransferListener {}'
'C'='package androidx.media3.common; public class C {public static final int LENGTH_UNSET=-1,RESULT_END_OF_INPUT=-1;}'
'PlaybackService'='package com.syncbeat.app; class PlaybackService { static final String USER_AGENT="benchmark"; }'
'DataSource'='package androidx.media3.datasource; public interface DataSource { interface Factory {DataSource createDataSource();} void addTransferListener(TransferListener t); long open(DataSpec d) throws java.io.IOException; int read(byte[] b,int o,int l) throws java.io.IOException; android.net.Uri getUri(); java.util.Map<String,java.util.List<String>> getResponseHeaders(); void close() throws java.io.IOException; }'
}
foreach ($name in $stubs.Keys) {
    Set-Content "$work/$name.java" $stubs[$name] -Encoding ascii
}

& "$env:JAVA_HOME/bin/javac.exe" -cp $classpath -d "$work/classes" "$work/*.java" "$SourceDir/Stream*.java" "$PSScriptRoot/Stream*.java"
if ($LASTEXITCODE) { throw 'Compilation failed' }
& "$env:JAVA_HOME/bin/java.exe" -cp "$classpath;$work/classes" com.syncbeat.app.StreamPrefixTest
if ($LASTEXITCODE) { throw 'Prefix test failed' }
$flags = if ($Baseline) { '--baseline' } else { @() }
& "$env:JAVA_HOME/bin/java.exe" -cp "$classpath;$work/classes" com.syncbeat.app.StreamLatencyTest @flags
if ($LASTEXITCODE) { throw 'Latency test failed' }
