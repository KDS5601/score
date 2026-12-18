"""List public image IDs from the first page of the shared Drive folder."""
import json
import re
from html.parser import HTMLParser
from urllib.request import urlopen

FOLDER = 'https://drive.google.com/drive/folders/1-vN954CYbRm3fh4buzOFPUWcxWZ_WgZG'


class Folder(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.row = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'tr':
            self.row = attrs.get('data-id')
        title = attrs.get('data-tooltip') or ''
        if self.row and re.fullmatch(r'[\w-]{10,100}', self.row, re.ASCII):
            if re.search(r'\.(?:jpe?g|png|webp|gif|avif)(?:\s|$)', title, re.I):
                self.ids.append(self.row)
                self.row = None

    def handle_endtag(self, tag):
        if tag == 'tr':
            self.row = None


if __name__ == '__main__':
    with urlopen(FOLDER, timeout=30) as response:
        if not response.url.startswith(FOLDER):
            raise RuntimeError('Drive folder unavailable')
        folder = Folder()
        folder.feed(response.read().decode())
        print(json.dumps(list(dict.fromkeys(folder.ids))))
