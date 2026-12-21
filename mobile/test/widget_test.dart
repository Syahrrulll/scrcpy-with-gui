import 'package:flutter_test/flutter_test.dart';
import 'package:scrcpyhub_mobile/main.dart';

void main() {
  testWidgets('ScrcpyHubMobileApp renders Monochrome Bento Home', (WidgetTester tester) async {
    await tester.pumpWidget(const ScrcpyHubMobileApp());
    expect(find.text('ScrcpyHub'), findsOneWidget);
  });
}
