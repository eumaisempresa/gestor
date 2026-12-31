import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
OFFICIAL = (
    'Você recebeu aqui conteúdo de qualidade, do tipo que normalmente custaria alto. '
    'Nós disponibilizamos para você crescer, com o EU+ ao seu lado, sem colocar preço no valor do seu desenvolvimento. '
    'Se a gratidão pelo que aprendeu te move, faça uma contribuição voluntária pelo link. '
    'E compartilhe e divulgue nossas trilhas de formação, para que outras pessoas também recebam.'
)


class ContributionInvitationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / 'app.js').read_text(encoding='utf-8')
        cls.css = (ROOT / 'styles.css').read_text(encoding='utf-8')

    def test_official_copy_is_exact_and_appears_once_in_source(self):
        self.assertEqual(1, self.app.count(OFFICIAL))

    def test_invitation_helper_remains_available_without_local_approval_gate(self):
        self.assertIn('function contributionInvitation()', self.app)
        self.assertIn('contributionInvitation()', self.app)
        self.assertNotIn('if (savedValid)', self.app)
        self.assertIn('A contribuição é opcional e não condiciona acesso, andamento ou certificado.', self.app)

    def test_prepared_certificate_includes_printable_learning_record_and_actions(self):
        self.assertIn('certificate-learning', self.app)
        self.assertIn("const learning = el('section', 'certificate-learning print-document hidden')", self.app)
        self.assertIn("const allowedIssueKeys = new Set(['issued', 'replayed', 'printedName', 'verificationCode', 'issuedAt', 'displayRevocationToken', 'operationalLink'])", self.app)
        self.assertIn("issued.issued !== true", self.app)
        self.assertIn("issued.replayed !== undefined && typeof issued.replayed !== 'boolean'", self.app)
        self.assertIn("issued.operationalLink !== undefined && typeof issued.operationalLink !== 'string'", self.app)
        self.assertIn("typeof displayToken === 'string' && (!displayToken.trim() || /^[a-f0-9]{64}$/i.test(displayToken.trim()))", self.app)
        self.assertIn("issued.verificationCode", self.app)
        self.assertNotIn('preparedInvitation', self.app)
        self.assertIn('.certificate-learning .contribution-actions .button{display:inline-flex!important}', self.css)
        self.assertIn('break-before:page', self.css)

    def test_contribution_and_sharing_have_equal_visual_weight(self):
        self.assertIn("link('Contribuição voluntária', 'https://www.asaas.com/000/c/sn1pse2obv3fpi7w', 'button button-primary')", self.app)
        self.assertIn("actionButton('Compartilhar esta trilha', 'button button-primary'", self.app)
        self.assertNotIn('contribute.disabled = true', self.app)
        self.assertIn('.contribution-actions .button{width:100%', self.css)

    def test_contribution_has_no_unprovided_payment_destination_and_never_gates_completion(self):
        self.assertNotIn('donationRequired', self.app)
        self.assertNotIn('pixKey', self.app)
        self.assertEqual(1, self.app.count('https://www.asaas.com/000/c/sn1pse2obv3fpi7w'))
        self.assertNotIn('Link de contribuição voluntária ainda não informado', self.app)
        self.assertIn('A contribuição é opcional e não condiciona acesso, andamento ou certificado.', self.app)


if __name__ == '__main__':
    unittest.main()
