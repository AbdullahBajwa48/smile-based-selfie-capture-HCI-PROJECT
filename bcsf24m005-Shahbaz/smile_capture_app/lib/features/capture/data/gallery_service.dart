import 'package:gal/gal.dart';

/// Saves captured selfies directly to the phone's gallery offline and opens
/// the native device gallery app on request.
class GalleryService {
  static const _albumName = 'Smile Capture';

  Future<void> saveImage(String imagePath) async {
    await Gal.putImage(imagePath, album: _albumName);
  }

  Future<void> openGallery() async {
    await Gal.open();
  }
}
