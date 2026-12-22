# Opens the Windows Share sheet for files: Nearby Sharing, Mail and the installed apps (BOO's counterpart of AirDrop).
# Reads a JSON array of paths on stdin and stays until the share is finished or cancelled. Exit code 1: it could not open.
# A desktop app reaches the sheet through IDataTransferManagerInterop, which needs a window of its own, so this shows a
# fully transparent one. -Check does everything short of opening the sheet, with this script as the file.
param([switch]$Check)
$ErrorActionPreference = 'Stop'
try {
  $meta = Join-Path $env:windir 'System32\WinMetadata'
  $net = [System.Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()
  # Add-Type takes a .winmd path for an assembly name, so the C# compiler is called directly.
  $options = New-Object System.CodeDom.Compiler.CompilerParameters
  $options.GenerateInMemory = $true
  foreach ($n in 'System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Runtime', 'System.Threading.Tasks',
    'System.Runtime.WindowsRuntime', 'System.Runtime.InteropServices.WindowsRuntime') { [void]$options.ReferencedAssemblies.Add((Join-Path $net "$n.dll")) }
  foreach ($n in 'Windows.ApplicationModel', 'Windows.Foundation', 'Windows.Storage', 'Windows.UI') { [void]$options.ReferencedAssemblies.Add((Join-Path $meta "$n.winmd")) }
  $source = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Threading.Tasks;
using System.Windows.Forms;
using Windows.ApplicationModel.DataTransfer;
using Windows.Foundation;
using Windows.Storage;

[ComImport, Guid("3A3DCD6C-3EAB-43DC-BCDE-45671CE800C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDataTransferManagerInterop {
  DataTransferManager GetForWindow([In] IntPtr window, [In] ref Guid riid);
  void ShowShareUIForWindow(IntPtr window);
}

public class ShareWindow : Form {
  readonly List<IStorageItem> items = new List<IStorageItem>();
  DataTransferManager manager;
  IDataTransferManagerInterop interop;

  public ShareWindow(string[] paths) {
    // Off the UI thread: waiting for these on it would deadlock.
    Task.Run(() => {
      foreach (string p in paths) {
        if (System.IO.Directory.Exists(p)) items.Add((IStorageItem)Wait(StorageFolder.GetFolderFromPathAsync(p)));
        else items.Add((IStorageItem)Wait(StorageFile.GetFileFromPathAsync(p)));
      }
    }).Wait();
    FormBorderStyle = FormBorderStyle.None;
    StartPosition = FormStartPosition.CenterScreen;
    ShowInTaskbar = false;
    TopMost = true;
    Opacity = 0;
    Width = 480;
    Height = 360;
    Timer limit = new Timer { Interval = 5 * 60 * 1000 };
    limit.Tick += delegate { Close(); };
    limit.Start();
  }

  // The `await` support in .NET Framework needs an SDK-only metadata file, so this waits by itself.
  static object Wait<T>(IAsyncOperation<T> operation) {
    while (operation.Status == AsyncStatus.Started) System.Threading.Thread.Sleep(10);
    return operation.GetResults();
  }

  /// <summary>Connects this window to the system's share manager.</summary>
  public void Connect() {
    interop = (IDataTransferManagerInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(DataTransferManager));
    Guid iid = new Guid("a5caee9b-8708-49d1-8d36-67d25a8da00c");
    manager = interop.GetForWindow(Handle, ref iid);
    manager.DataRequested += OnDataRequested;
  }

  protected override void OnShown(EventArgs e) {
    base.OnShown(e);
    Activate();
    Connect();
    interop.ShowShareUIForWindow(Handle);
  }

  void OnDataRequested(DataTransferManager sender, DataRequestedEventArgs args) {
    DataPackage data = args.Request.Data;
    data.Properties.Title = items.Count == 1 ? items[0].Name : items.Count + " files";
    data.SetStorageItems(items);
    data.RequestedOperation = DataPackageOperation.Copy;
    data.ShareCompleted += delegate { Finish(); };
    data.ShareCanceled += delegate { Finish(); };
  }

  void Finish() { BeginInvoke(new Action(Close)); }
}
'@
  $built = (New-Object Microsoft.CSharp.CSharpCodeProvider).CompileAssemblyFromSource($options, $source)
  if ($built.Errors.HasErrors) { throw (($built.Errors | ForEach-Object { "$_" }) -join "`n") }
  $window = $built.CompiledAssembly.GetType('ShareWindow', $true)
  if ($Check) { [Activator]::CreateInstance($window, [object[]]@(, [string[]]@($PSCommandPath))).Connect(); 'ok'; exit 0 }
  # stdin is UTF-8, whatever the console code page is.
  $json = (New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)).ReadToEnd()
  $paths = [string[]]@($json | ConvertFrom-Json | ForEach-Object { $_ })
  [System.Windows.Forms.Application]::Run([Activator]::CreateInstance($window, [object[]]@(, $paths)))
  exit 0
} catch {
  [Console]::Error.WriteLine($_.Exception.ToString())
  exit 1
}
