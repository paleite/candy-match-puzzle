"""Extract a bitmap from a local Flash SWF. Usage: python3 extract.py FILE ID OUTPUT."""
import io
import struct
import sys
import zlib
from pathlib import Path
from PIL import Image


def extract(path, wanted):
    data = Path(path).read_bytes()
    signature = data[:3]
    if signature == b"CWS":
        body = zlib.decompress(data[8:])
    elif signature == b"FWS":
        body = data[8:]
    else:
        raise ValueError("Only uncompressed and zlib-compressed SWFs are supported")
    pos = (5 + 4 * (body[0] >> 3) + 7) // 8 + 4
    while pos + 2 <= len(body):
        header = struct.unpack_from("<H", body, pos)[0]
        pos += 2
        tag, length = header >> 6, header & 63
        if length == 63:
            length = struct.unpack_from("<I", body, pos)[0]
            pos += 4
        payload = body[pos:pos + length]
        pos += length
        if tag not in (35, 36) or len(payload) < 2:
            continue
        if struct.unpack_from("<H", payload)[0] != wanted:
            continue
        if tag == 35:
            offset = struct.unpack_from("<I", payload, 2)[0]
            image = Image.open(io.BytesIO(payload[6:6 + offset])).convert("RGBA")
            image.putalpha(Image.frombytes("L", image.size, zlib.decompress(payload[6 + offset:])))
            return image
        _, fmt, width, height = struct.unpack_from("<HBHH", payload)
        if fmt != 5:
            raise ValueError(f"Unsupported lossless bitmap format {fmt}")
        return Image.frombytes("RGBA", (width, height), zlib.decompress(payload[7:]), "raw", "ARGB")
    raise ValueError(f"Bitmap {wanted} not found")


if __name__ == "__main__":
    extract(sys.argv[1], int(sys.argv[2])).save(sys.argv[3])
