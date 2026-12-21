"""
ScrcpyHub Standalone Windows Virtual Camera Bridge
Reads raw RGB24 frames from stdin (piped by ffmpeg from scrcpy camera stream)
and writes them directly into obs-virtualcam-module64.dll shared memory via pyvirtualcam.
No OBS Studio installation required — only the DirectShow virtual cam DLL registered.
"""
import argparse
import sys
import numpy as np


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=720)
    parser.add_argument("--fps", type=int, default=30)
    args = parser.parse_args()

    try:
        import pyvirtualcam
    except Exception as e:
        print(f"VCAM_ERROR:PYVIRTUALCAM_MISSING:{e}", flush=True)
        sys.exit(2)

    width = args.width
    height = args.height
    fps = args.fps
    frame_bytes = width * height * 3

    try:
        cam = pyvirtualcam.Camera(
            width=width,
            height=height,
            fps=fps,
            fmt=pyvirtualcam.PixelFormat.RGB,
            backend="obs",
        )
    except Exception as e:
        msg = str(e)
        if "OBS Virtual Camera" in msg or "not installed" in msg.lower() or "device" in msg.lower():
            print(f"VCAM_ERROR:DRIVER_NOT_REGISTERED:{msg}", flush=True)
        else:
            print(f"VCAM_ERROR:OPEN_FAILED:{msg}", flush=True)
        sys.exit(3)

    friendly_name = "ScrcpyHub Virtual Camera"
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, r"CLSID\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}") as k:
            val, _ = winreg.QueryValueEx(k, "")
            if isinstance(val, str) and val.strip():
                friendly_name = val.strip()
    except Exception:
        pass

    print(f"VCAM_READY:{friendly_name}:{width}x{height}@{fps}", flush=True)

    stdin = sys.stdin.buffer
    buf = bytearray(frame_bytes)
    mv = memoryview(buf)

    try:
        while True:
            read_total = 0
            while read_total < frame_bytes:
                n = stdin.readinto(mv[read_total:])
                if not n:
                    return
                read_total += n
            frame = np.frombuffer(buf, dtype=np.uint8).reshape((height, width, 3))
            cam.send(frame)
            cam.sleep_until_next_frame()
    except KeyboardInterrupt:
        pass
    finally:
        cam.close()


if __name__ == "__main__":
    main()
