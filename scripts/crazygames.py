"""Stage the standalone game separately from its CrazyGames listing media."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import shutil


ROOT = Path(__file__).resolve().parents[1]
MEDIA = ROOT / 'docs' / 'crazygames'
RELEASE = ROOT / 'release' / 'crazygames'


def stage():
    game = RELEASE / 'game'
    for directory in (game, RELEASE / 'covers', RELEASE / 'previews'):
        directory.mkdir(exist_ok=True, parents=True)

    source = ROOT / 'index.html'
    data = source.read_bytes()
    if b'<script type="module">' not in data or b'<meta name="skystrike-service"' in data:
        raise ValueError('Run npm run build to regenerate the standalone game.')
    if len(data) > 20_000_000:
        raise ValueError('The build exceeds the mobile homepage size limit.')

    shutil.copyfile(source, game / 'index.html')
    archive = RELEASE / 'Skystrike.zip'
    with ZipFile(archive, 'w', ZIP_DEFLATED, compresslevel=9) as bundle:
        bundle.write(source, 'index.html')
    with ZipFile(archive) as bundle:
        if bundle.namelist() != ['index.html'] or bundle.read('index.html') != data:
            raise ValueError('The archive does not match the standalone release.')

    for shape in ('landscape', 'portrait', 'square'):
        shutil.copyfile(MEDIA / f'{shape}.jpg', RELEASE / 'covers' / f'{shape}.jpg')
    shutil.copyfile(MEDIA / 'README.md', RELEASE / 'listing.md')
    print(f'Staged {len(data):,} bytes of game content in {RELEASE}')
    print('Keep the two gameplay videos in previews/ and upload them separately.')


if __name__ == '__main__':
    stage()
