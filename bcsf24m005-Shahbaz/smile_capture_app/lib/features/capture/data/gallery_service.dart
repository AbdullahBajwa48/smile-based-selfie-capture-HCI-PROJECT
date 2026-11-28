import 'package:gal/gal.dart';

/// Saves captured selfies directly to the phone's gallery offline.
class GalleryService {
  static const _albumName = 'Smile Capture';

  Future<void> saveImage(String imagePath) async {
    final hasAccess = await Gal.hasPermission(toAlbum: true);
    if (!hasAccess) {
      final granted = await Gal.requestPermission(toAlbum: true);
      if (!granted) {
        throw GalException.accessDenied();
      }
    }
    await Gal.putImage(imagePath, album: _albumName);
  }
}
